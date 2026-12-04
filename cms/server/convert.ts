import { CONTENT_DIR, parsePost, type Draft, type Post } from "../format";
import type { Folders } from "../folders";
import { comparePages, parentKey, withPageOrder } from "../page-order";
import { cleanEditorDocument } from "../editor-document";
import { publishedFingerprint } from "../published-fingerprint";
import { listDir, readFile } from "./github";
import { applyParent, readHierarchy } from "./hierarchy";
import { HttpError, ID, type AdminEnv } from "./http";
import { projectEnvironment } from "./project-environment";
import { cleanResearchItem, type ResearchItem } from "../research";

export type ConversionWorkspace = "writing" | "projects";
export type ConversionInput = { version: 1; sourceWorkspace: ConversionWorkspace; id: string; base: string };
export type ConversionResult = {
  post: Draft;
  targetWorkspace: ConversionWorkspace;
  source: ConversionInput;
  revisionCount: number;
  researchCount: number;
  replayed: boolean;
  notices: string[];
  /** v2: pages in the copy (root plus copied descendants). */
  pageCount?: number;
  /** v2: polls given new IDs with zero votes. */
  pollCount?: number;
  /** v2: links to outside pages rewritten to their public URLs. */
  linkCount?: number;
  /** v2: trashed descendants (with anything under them) left out. */
  skippedCount?: number;
};

export class ConversionError extends HttpError {
  constructor(readonly code: string, message: string, status = 409) { super(message, status); }
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const MAX_OBJECT_BYTES = 2 * 1024 * 1024;
const MAX_PLAN_BYTES = 12 * 1024 * 1024;
const MAX_PAGES = 500;
const MAX_REVISIONS = 120;
const notices = [
  "The source, its live URL, schedule, and incoming links remain unchanged.",
  "The copy is an unpublished top-level draft with no URL or schedule. Folder and collection placement stay with the source. Linked notes and excerpts are copied with new identities.",
  "Uploaded media URLs are shared, not duplicated. Saved revisions are copied; the editor undo stack is not. Normal revision retention still applies.",
];
const currentKey = (id: string) => `drafts/${id}/current.json`;
const revisionPrefix = (id: string) => `drafts/${id}/rev/`;
const byteLength = (text: string) => new TextEncoder().encode(text).byteLength;
const fingerprint = async (value: unknown) => (await publishedFingerprint(JSON.stringify(value)))!;
const conflict = () => new ConversionError("destination_conflict", "The reserved destination already contains different data. Nothing was overwritten. Keep the existing page and save a new source version before trying again.");
const changed = () => new ConversionError("source_changed", "The source, history, or workspace changed during conversion. Reload and save the source, then convert its latest saved version. The original is unchanged.");

export function parseConversionInput(value: unknown): ConversionInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ConversionError("invalid_input", "Expected a conversion request.", 400);
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !["version", "sourceWorkspace", "id", "base"].includes(key)) ||
    v.version !== 1 || !["writing", "projects"].includes(String(v.sourceWorkspace)) ||
    typeof v.id !== "string" || !ID.test(v.id) || typeof v.base !== "string" ||
    !ISO.test(v.base) || !Number.isFinite(Date.parse(v.base)) || new Date(v.base).toISOString() !== v.base) {
    throw new ConversionError("invalid_input", "Use version 1, a writing/projects sourceWorkspace, a valid id, and the saved updatedAt as base.", 400);
  }
  return { version: 1, sourceWorkspace: v.sourceWorkspace as ConversionWorkspace, id: v.id, base: v.base };
}

type Stored<T> = { value: T; etag: string; metadata: Record<string, string> };
async function readObject<T>(bucket: R2Bucket, key: string, limit = MAX_OBJECT_BYTES): Promise<Stored<T> | null> {
  const object = await bucket.get(key);
  if (!object) return null;
  if (object.size > limit) throw new ConversionError("size_limit", "This conversion exceeds the safe size limit. Use an export/import workflow for this document.", 413);
  const text = await object.text();
  if (byteLength(text) > limit) throw new ConversionError("size_limit", "This conversion exceeds the safe size limit. Use an export/import workflow for this document.", 413);
  try { return { value: JSON.parse(text) as T, etag: object.etag, metadata: object.customMetadata ?? {} }; }
  catch { throw new ConversionError("invalid_storage", "A stored document cannot be read safely. Repair it from a backup before converting."); }
}

async function listObjects(bucket: R2Bucket, prefix: string, limit: number, delimiter?: string) {
  const objects: { key: string; etag: string }[] = [], prefixes: string[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const page = await bucket.list({ prefix, delimiter, cursor, limit: 1000 });
    objects.push(...page.objects.map(o => ({ key: o.key, etag: o.etag })));
    prefixes.push(...page.delimitedPrefixes);
    if (objects.length + prefixes.length > limit) throw new ConversionError("size_limit", "This workspace or history exceeds the conversion scan limit. Use an export/import workflow.", 413);
    cursor = page.truncated ? page.cursor : undefined;
    if (page.truncated && (!cursor || seen.has(cursor))) throw new ConversionError("incomplete_scan", "Storage returned an incomplete listing. Retry conversion.", 503);
    if (cursor) seen.add(cursor);
  } while (cursor);
  objects.sort((a, b) => a.key.localeCompare(b.key));
  return { objects, prefixes: prefixes.sort() };
}

/** Bypass livePosts' cache and its skip-on-parse-error behavior for safety checks. */
async function publicPages(env: AdminEnv) {
  const files = (await listDir(env, CONTENT_DIR)).filter(f => f.name.endsWith(".md")).sort((a, b) => a.path.localeCompare(b.path));
  if (files.length > MAX_PAGES) throw new ConversionError("size_limit", "Too many published pages to verify safely. Use an export/import workflow.", 413);
  const pages = [];
  for (const file of files) {
    const text = await readFile(env, file.path);
    try {
      if (text === null || byteLength(text) > MAX_OBJECT_BYTES) throw new Error();
      pages.push({ post: parsePost(text), fingerprint: await fingerprint(text) });
    } catch { throw new ConversionError("invalid_public_source", "A published file could not be verified. Repair or finish publishing that file before conversion."); }
  }
  return pages;
}

/** Inspect both stored parentId and hierarchy overrides, including Git-only children. */
async function sourceState(env: AdminEnv, input: ConversionInput) {
  const hierarchy = await readHierarchy(env);
  const listing = await listObjects(env.WRITING, "drafts/", MAX_PAGES, "/");
  const drafts: Stored<Draft>[] = [];
  for (const prefix of listing.prefixes) {
    const id = /^drafts\/([a-z0-9]{6,32})\/$/.exec(prefix)?.[1];
    if (!id) throw new ConversionError("invalid_storage", "A draft has an unsupported identity. Repair it before conversion.");
    const item = await readObject<Draft>(env.WRITING, currentKey(id));
    if (item) {
      validateDraft(item.value, id);
      drafts.push(item);
    }
  }
  const source = drafts.find(d => d.value.id === input.id);
  if (!source) throw new ConversionError("source_missing", "Open and save this page in its source workspace before converting. A Git-only page is never adopted by conversion.", 404);
  if (source.value.updatedAt !== input.base) throw changed();
  if (source.value.trashedAt) throw new ConversionError("source_trashed", "Restore the source from Trash before converting.");
  const live = await publicPages(env);
  const pages = [...drafts.map(d => d.value), ...live.map(p => p.post).filter(p => !drafts.some(d => d.value.id === p.id))];
  if (pages.some(p => p.id !== input.id && applyParent(p, hierarchy.value).parentId === input.id) ||
    Object.entries(hierarchy.value.parents).some(([id, parent]) => id !== input.id && parent === input.id)) {
    throw new ConversionError("subtree_unsupported", "This page has child pages (possibly in Trash). Subtree conversion needs atomic tree support and is blocked. Convert individual leaf pages instead; the original tree stays intact.");
  }
  if (applyParent(source.value, hierarchy.value).parentId === input.id) throw new ConversionError("invalid_hierarchy", "This page is its own parent. Repair its location before converting.");
  const research = await listObjects(env.WRITING, "research/", MAX_PAGES);
  const linkedResearch: ResearchItem[] = [];
  for (const item of research.objects) {
    const record = await readObject<ResearchItem>(env.WRITING, item.key);
    if (!record || record.etag !== item.etag) throw changed();
    if (record.value.rules?.include?.includes(input.id) || (record.value.pageId === input.id && record.value.kind === "collection")) {
      throw new ConversionError("linked_collection", "This page belongs to a saved collection. Collections can include other pages and workspace filters, so they need a coordinated copy. The source and its collection remain unchanged.");
    }
    if (record.value.pageId === input.id) {
      if (!/^[\w-]{8,80}$/.test(record.value.id) || item.key !== `research/${record.value.id}.json`) throw new ConversionError("invalid_research", "A linked research record has an invalid identity. Repair it before copying.");
      try { cleanResearchItem(record.value, record.value.id, record.value.updatedAt, record.value); }
      catch { throw new ConversionError("invalid_research", "A linked research record cannot be safely copied. Repair it before copying."); }
      linkedResearch.push(record.value);
    }
  }
  const history = await listObjects(env.WRITING, revisionPrefix(input.id), MAX_REVISIONS);
  return { source, history, linkedResearch, guard: await fingerprint({
    hierarchy: hierarchy.etag ?? null,
    drafts: drafts.map(d => [d.value.id, d.etag]),
    live: live.map(p => [p.post.id, p.fingerprint]), research: research.objects, history: history.objects,
  }) };
}

function validateDraft(value: Draft, id: string) {
  if (!value || typeof value !== "object" || value.id !== id || typeof value.title !== "string" ||
    typeof value.body !== "string" || value.body.length > 400000 || !Array.isArray(value.tags) ||
    !["draft", "scheduled", "published"].includes(value.status) || typeof value.updatedAt !== "string") {
    throw new ConversionError("invalid_document", "A saved document or revision is malformed. Repair it from history before converting.");
  }
  try { cleanEditorDocument(value.editorDocument, value.body); }
  catch { throw new ConversionError("invalid_editor_document", "A saved editor document or revision has an unsupported schema or mismatched Markdown. Repair that saved version before converting."); }
}

/** Remap only self references. Other private references must never resolve to an unrelated target ID. */
function remapDocument<T>(source: T, id: string, context: string, sourceId: string): T {
  const blocked = () => new ConversionError("unsafe_reference", `${context} contains a page reference outside this copy. Replace it with an explicit public URL in a separate draft, or use a migration that includes the referenced pages and history.`);
  const walk = (value: unknown, depth = 0): unknown => {
    if (depth > 60) throw new ConversionError("invalid_document", "Document metadata is nested too deeply to convert safely.");
    if (typeof value === "string") {
      if (/data-poll\s*=|\[Pending media:|blob:/i.test(value)) throw new ConversionError("unsafe_media", `${context} contains a poll or pending local media. Finish uploads, or use a separate draft without polls; poll votes cannot be safely copied.`);
      if (/%23page|#page%3d/i.test(value)) throw blocked();
      return value.replace(/#page=([^\s"'<>()[\]\\&]+)/g, (_match, target: string) => {
        if (target !== sourceId) throw blocked();
        return `#page=${id}`;
      });
    }
    if (Array.isArray(value)) return value.map(v => walk(v, depth + 1));
    if (!value || typeof value !== "object") return value;
    const object = value as Record<string, unknown>;
    if (object.type === "poll") throw new ConversionError("unsafe_media", `${context} contains a poll. Use a separate draft without polls; copied polls would share live vote state.`);
    if (object.kind === "page" && object.id !== sourceId) throw blocked();
    return Object.fromEntries(Object.entries(object).map(([key, v]) => [key,
      object.kind === "page" && key === "id" ? id : walk(v, depth + 1),
    ]));
  };
  return walk(source) as T;
}

type Plan = {
  version: 1;
  input: ConversionInput;
  token: string;
  targetId: string;
  at: string;
  guard: string;
  source: Draft;
  revisions: { at: string; value: Draft; metadata: Record<string, string> }[];
  research?: { source: ResearchItem; targetId: string }[];
};

function draftCopy(plan: Plan, source: Draft, target: ConversionWorkspace, historical = false): Draft {
  const copy = remapDocument(source, plan.targetId, historical ? "A saved revision" : "The source", plan.input.id);
  // Keep project metadata even in Writing. Existing saves spread the stored draft,
  // so a Project -> Writing -> Project roundtrip retains all project fields.
  if (target === "projects") copy.kind = "project";
  else delete copy.kind;
  delete copy.publicationReceipt;
  return { ...copy, id: plan.targetId, creationRequestId: plan.token, parentId: null,
    slug: "", status: "draft", publishAt: null, publishedAt: null, liveSlug: null,
    redirectFrom: [], publishedFingerprint: null, trashedAt: null, dirty: true,
    createdAt: historical ? source.createdAt : plan.at, updatedAt: historical ? source.updatedAt : plan.at };
}

function researchCopy(plan: Plan, item: NonNullable<Plan["research"]>[number]): ResearchItem {
  const copy = remapDocument(item.source, plan.targetId, "Linked research", plan.input.id);
  return { ...copy, id: item.targetId, pageId: plan.targetId,
    // Keep an existing stale-source warning; only remap a previously current link.
    sourceUpdatedAt: copy.sourceUpdatedAt === plan.source.updatedAt ? plan.at : copy.sourceUpdatedAt };
}

async function writeOnce(bucket: R2Bucket, key: string, value: unknown, metadata: Record<string, string>) {
  const text = JSON.stringify(value);
  const written = await bucket.put(key, text, { onlyIf: { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" }, customMetadata: metadata });
  if (written) return;
  const existing = await readObject<unknown>(bucket, key, MAX_PLAN_BYTES);
  if (!existing || JSON.stringify(existing.value) !== text || existing.metadata.conversion !== metadata.conversion) throw conflict();
}

/**
 * Source-preserving COPY. R2 has no multi-object transaction and shared readers
 * do not understand staging, so v1 refuses subtrees. Revisions are staged first;
 * current.json is the only visibility point. Linked research is hidden by its
 * conversionPage metadata until that point. No source write, publish, or delete.
 * The immutable plan archives the exact original data, including lifecycle fields.
 * Same source workspace/id/base always yields the same operation and destination.
 * Since v2 this path only resumes or replays plans that v1 already reserved.
 */
async function convertDocumentV1(env: AdminEnv, input: ConversionInput): Promise<ConversionResult> {
  const targetWorkspace = input.sourceWorkspace === "projects" ? "writing" : "projects";
  const sourceEnv = input.sourceWorkspace === "projects" ? projectEnvironment(env) : env;
  const targetEnv = targetWorkspace === "projects" ? projectEnvironment(env) : env;
  const bucket = targetEnv.WRITING;
  const digest = await fingerprint(["document-conversion-v1", input.sourceWorkspace, input.id, input.base]);
  const token = `conversion-v1:${digest}`;
  const planKey = `conversions/v1/${digest}/plan.json`, doneKey = `conversions/v1/${digest}/complete.json`;
  const targetId = digest.slice(0, 12);
  let stored = await readObject<Plan>(bucket, planKey, MAX_PLAN_BYTES);

  const result = async (plan: Plan, replayed: boolean): Promise<ConversionResult | null> => {
    const existing = await readObject<Draft>(bucket, currentKey(targetId));
    if (!existing) {
      if (await bucket.head(doneKey)) throw new ConversionError("destination_removed", "This saved version was already converted, but the copy was deleted. Restore it from Trash or save a new source version to create another copy.");
      return null;
    }
    if (existing.value.creationRequestId !== token || existing.value.id !== targetId) throw conflict();
    await writeOnce(bucket, doneKey, { version: 1, targetId, token }, { conversion: token });
    const warnings = [...notices];
    try {
      const at = new Date().toISOString();
      await bucket.put("meta/pulse", JSON.stringify({ at, id: targetId }), { customMetadata: { at, id: targetId } });
    } catch { warnings.push("The copy was saved, but workspace refresh failed. Refresh the destination list manually."); }
    return { post: existing.value, source: input, targetWorkspace, revisionCount: plan.revisions.length, researchCount: plan.research?.length ?? 0, replayed, notices: warnings };
  };

  try {
    if (stored) {
      if (stored.value.version !== 1 || stored.value.token !== token || stored.value.targetId !== targetId || JSON.stringify(stored.value.input) !== JSON.stringify(input)) throw conflict();
      const completed = await result(stored.value, true);
      if (completed) return completed;
    }
    const state = await sourceState(sourceEnv, input);
    if (stored && state.guard !== stored.value.guard) throw changed();
    if (!stored) {
      const revisions: Plan["revisions"] = [];
      let size = byteLength(JSON.stringify(state.source.value)) + byteLength(JSON.stringify(state.linkedResearch));
      if (size > MAX_PLAN_BYTES - 100000) throw new ConversionError("size_limit", "This document and linked research exceed the 12 MiB conversion limit.", 413);
      for (const item of state.history.objects) {
        const at = item.key.slice(revisionPrefix(input.id).length, -5);
        if (!item.key.endsWith(".json") || !ISO.test(at) || !Number.isFinite(Date.parse(at))) throw new ConversionError("invalid_history", "A revision has an unsupported timestamp. Repair the history before converting.");
        const revision = await readObject<Draft>(sourceEnv.WRITING, item.key);
        if (!revision || revision.etag !== item.etag) throw changed();
        validateDraft(revision.value, input.id);
        size += byteLength(JSON.stringify(revision.value));
        if (size > MAX_PLAN_BYTES - 100000) throw new ConversionError("size_limit", "This history exceeds the 12 MiB conversion limit. Use an export/import workflow.", 413);
        revisions.push({ at, value: revision.value, metadata: revision.metadata });
      }
      const research: NonNullable<Plan["research"]> = [];
      for (const source of state.linkedResearch) research.push({ source, targetId: `copy-${(await fingerprint([token, source.id])).slice(0, 32)}` });
      const plan: Plan = { version: 1, input, token, targetId, at: new Date().toISOString(), guard: state.guard, source: state.source.value, revisions, research };
      draftCopy(plan, plan.source, targetWorkspace);
      for (const rev of revisions) draftCopy(plan, rev.value, targetWorkspace, true);
      for (const item of research) researchCopy(plan, item);
      // Reserve no destination data until every source revision has passed validation.
      // Another request may already be staging this same deterministic copy.
      // Reserve/read the immutable plan first; destination checks below verify
      // ownership without mistaking a concurrent retry's revisions for a clash.
      const saved = await bucket.put(planKey, JSON.stringify(plan), { onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } });
      stored = saved ? { value: plan, etag: saved.etag, metadata: {} } : await readObject<Plan>(bucket, planKey, MAX_PLAN_BYTES);
      if (!stored || stored.value.token !== token || stored.value.guard !== state.guard) throw changed();
    }
    const plan = stored.value;
    // Another retry may have finished while this request performed its scan.
    const completed = await result(plan, true);
    if (completed) return completed;
    const destinationHierarchy = await readHierarchy(targetEnv);
    if (Object.hasOwn(destinationHierarchy.value.parents, targetId) || Object.values(destinationHierarchy.value.parents).includes(targetId) ||
      Object.entries(destinationHierarchy.value.orders ?? {}).some(([parent, ids]) => parent === targetId || ids.includes(targetId)) ||
      await bucket.head(`scheduled/${targetId}`) || await bucket.head(`indexes/private/${targetId}.json`) ||
      (await publicPages(targetEnv)).some(p => p.post.id === targetId)) throw conflict();
    const allowed = new Set(plan.revisions.map(r => `${revisionPrefix(targetId)}${r.at}.json`));
    for (const object of (await listObjects(bucket, `drafts/${targetId}/`, MAX_REVISIONS + 2)).objects) {
      if (object.key === currentKey(targetId)) continue; // Final create-only write resolves this race.
      if (!allowed.has(object.key)) throw conflict();
    }
    for (const rev of plan.revisions) {
      await writeOnce(bucket, `${revisionPrefix(targetId)}${rev.at}.json`, draftCopy(plan, rev.value, targetWorkspace, true), { ...rev.metadata, conversion: token });
    }
    for (const item of plan.research ?? []) {
      const copy = researchCopy(plan, item);
      copy.sourceFingerprint = await publishedFingerprint(copy.body) ?? undefined;
      await writeOnce(bucket, `research/${item.targetId}.json`, copy, { conversion: token, conversionPage: targetId });
    }
    // Detect source saves (including same-timestamp overwrites), history pruning,
    // hierarchy/research changes and Git-only descendants before exposing the copy.
    if ((await sourceState(sourceEnv, input)).guard !== plan.guard) throw changed();
    const copy = draftCopy(plan, plan.source, targetWorkspace);
    const created = await bucket.put(currentKey(targetId), JSON.stringify(copy), {
      onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" },
      customMetadata: { conversion: token, title: copy.title.slice(0, 200), status: "draft", updatedAt: copy.updatedAt },
    });
    const answer = await result(plan, !created);
    if (!answer) throw new ConversionError("copy_incomplete", "The copy could not be confirmed. Retry the same saved version; no original was changed.", 503);
    return answer;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Includes unknown write outcomes. Never roll back: a concurrent retry or user
    // may already own/edit the copy. Create-only retries recover the exact plan.
    throw new ConversionError("copy_incomplete", "Conversion could not be confirmed. Retry the same saved source version to resume or find its copy. Nothing in the source was changed.", 503);
  }
}

/*
 * ── v2: subtree copy ───────────────────────────────────────────────────────
 *
 * Why a new plan version instead of extending v1: a v1 plan describes exactly
 * one page (one targetId, one history) and its guard covers a different scan.
 * Reading a v1 plan with v2 semantics, or the reverse, could expose a copy that
 * neither version validated. So v2 plans live under conversions/v2/, hash a
 * "document-conversion-v2" digest input (new destination IDs), and v1 plans
 * already in storage keep replaying through convertDocumentV1 unchanged: the
 * same saved source version never produces two copies.
 *
 * What v2 copies, still as a source-preserving COPY with create-only writes:
 * - the source page and every non-trashed descendant (stored parentId plus
 *   hierarchy overrides). A trashed descendant and everything under it is
 *   skipped and reported in notices, because copying Trash would resurrect it.
 * - sibling order, encoded in the copies' createdAt (the list's fallback sort
 *   is createdAt descending), so no shared hierarchy/order file is rewritten.
 * - page references: IDs inside the copied set point at the copies; IDs outside
 *   become the page's public URL when it is published; otherwise conversion is
 *   refused. IDs are per workspace, so an outside ID is never kept: it could
 *   resolve to an unrelated page in the destination.
 * - polls: new deterministic IDs (same mapping in every page, revision and
 *   research note), so copies never share KV vote state and start at zero.
 * - folders: the destination folder with the same name (folder IDs are random
 *   per workspace, names are unique per workspace), else top level + notice.
 * - saved collections are not changed (notice only). They live in the source
 *   workspace and list source-workspace IDs; adding a destination ID there
 *   would point at nothing or at an unrelated page, and the destination has no
 *   "same" collection to join. Dynamic rules cannot span workspaces either.
 *
 * Visibility order: staging (revisions, hidden research), then a create-only
 * reveal marker written only after a final source check, then descendants'
 * current.json deepest-first with parentId already pointing at their copied
 * parent, and the root's current.json last. The root is the copy's visibility
 * and completion point: once it exists, the whole tree exists. An interrupted
 * run can briefly show copied descendants whose parent is not yet visible; the
 * list shows those as top-level rows labelled "In parent page", which is less
 * misleading than a visible root with silently missing children. After the
 * reveal marker a retry never re-checks the source: it finishes the immutable
 * plan, so a later source edit cannot strand a half-visible tree.
 */

const MAX_SUBTREE_PAGES = 100;
const FOLDERS_KEY = "meta/folders.json";
const POLL_ID = /^[a-z0-9]{6,32}$/;
const POLL_ATTR = /data-poll="([a-z0-9]{6,32})"/g;
const PAGE_REF = /#page=([^\s"'<>()[\]\\&]+)/g;
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const titled = (title: string) => `"${title.trim().slice(0, 80) || "Untitled"}"`;
const quoteTitles = (titles: string[]) => titles.slice(0, 5).map(titled).join(", ") + (titles.length > 5 ? ` and ${titles.length - 5} more` : "");

type Rewrite = {
  context: string;
  pages: Record<string, string>;
  links: Record<string, string>;
  polls: Record<string, string>;
  /** Scan mode: record unknown page and poll IDs instead of refusing them. */
  found?: { pages: Set<string>; polls: Set<string> };
};

/** One walker for scanning and copying, so both see exactly the same references. */
function rewrite<T>(source: T, r: Rewrite): T {
  const blocked = (id: string, how = "has no public URL") => new ConversionError("unsafe_reference",
    `${r.context} links to a page outside this copy that ${how} (${id.slice(0, 32)}). Publish that page, move it under the copied page, or remove the link; then save and convert again.`);
  const page = (id: string) => {
    if (Object.hasOwn(r.pages, id)) return `#page=${r.pages[id]}`;
    if (Object.hasOwn(r.links, id)) return r.links[id];
    if (r.found) { r.found.pages.add(id); return `#page=${id}`; }
    throw blocked(id);
  };
  const poll = (id: string) => {
    if (Object.hasOwn(r.polls, id)) return r.polls[id];
    if (r.found) { r.found.polls.add(id); return id; }
    throw new ConversionError("unsafe_media", `${r.context} contains a poll that was not planned. Retry the conversion.`);
  };
  const walk = (value: unknown, depth = 0): unknown => {
    if (depth > 60) throw new ConversionError("invalid_document", "Document metadata is nested too deeply to convert safely.");
    if (typeof value === "string") {
      if (/\[Pending media:|blob:/i.test(value)) throw new ConversionError("unsafe_media", `${r.context} contains pending local media. Finish the uploads and save before converting.`);
      if (/%23page|#page%3d/i.test(value)) throw blocked("encoded link", "is written in an encoded form that cannot be checked");
      if (/data-poll\s*=/i.test(value.replace(POLL_ATTR, ""))) throw new ConversionError("unsafe_media", `${r.context} contains a poll in an unsupported form. Recreate the poll in the editor, save, and convert again.`);
      return value.replace(POLL_ATTR, (_match, id: string) => `data-poll="${poll(id)}"`).replace(PAGE_REF, (_match, id: string) => page(id));
    }
    if (Array.isArray(value)) return value.map(v => walk(v, depth + 1));
    if (!isObject(value)) return value;
    const attrs = value.attrs;
    if (value.type === "mention" && isObject(attrs) && attrs.kind === "page" && typeof attrs.id === "string" &&
      !Object.hasOwn(r.pages, attrs.id) && Object.hasOwn(r.links, attrs.id)) {
      // Same text and URL as the rewritten Markdown checkpoint: [@label](/writing/slug).
      const label = String(attrs.label ?? "Page").replace(/[[\]\\\n\r]/g, " ");
      const marks = Array.isArray(value.marks) ? (walk(value.marks, depth + 1) as unknown[]) : [];
      return { type: "text", text: `@${label}`, marks: [...marks, { type: "link", attrs: { href: r.links[attrs.id] } }] };
    }
    if (value.kind === "page") {
      const id = String(value.id);
      if (!Object.hasOwn(r.pages, id)) {
        if (!r.found) throw blocked(id, "is stored in a form that cannot become a public link");
        r.found.pages.add(id);
      }
    }
    return Object.fromEntries(Object.entries(value).map(([key, v]) => {
      if (value.kind === "page" && key === "id" && Object.hasOwn(r.pages, String(v))) return [key, r.pages[String(v)]];
      if (value.type === "poll" && key === "attrs" && isObject(v) && typeof v.pollId === "string" && POLL_ID.test(v.pollId)) {
        return [key, walk({ ...v, pollId: poll(v.pollId) }, depth + 1)];
      }
      return [key, walk(v, depth + 1)];
    }));
  };
  return walk(source) as T;
}

type Live = { post: Post; fingerprint: string };
type Listing = Awaited<ReturnType<typeof listObjects>>;
type SubtreePage = { stored: Stored<Draft>; parentSourceId: string | null; depth: number; order: number; history: Listing };

/** Public URL of a published page, as the site's own page-mention resolver would render it. */
function publicUrl(page: Post, workspace: ConversionWorkspace) {
  if (page.kind !== "project" && page.page === false) return null;
  return `/${workspace}/${page.slug}`;
}

/** Inspect the whole subtree, its histories, research, folders and both workspaces' public pages. */
async function subtreeState(sourceEnv: AdminEnv, otherEnv: AdminEnv, input: ConversionInput) {
  const hierarchy = await readHierarchy(sourceEnv);
  const listing = await listObjects(sourceEnv.WRITING, "drafts/", MAX_PAGES, "/");
  const drafts = new Map<string, Stored<Draft>>();
  for (const prefix of listing.prefixes) {
    const id = /^drafts\/([a-z0-9]{6,32})\/$/.exec(prefix)?.[1];
    if (!id) throw new ConversionError("invalid_storage", "A draft has an unsupported identity. Repair it before conversion.");
    const item = await readObject<Draft>(sourceEnv.WRITING, currentKey(id));
    if (item) {
      validateDraft(item.value, id);
      drafts.set(id, item);
    }
  }
  const source = drafts.get(input.id);
  if (!source) throw new ConversionError("source_missing", "Open and save this page in its source workspace before converting. A Git-only page is never adopted by conversion.", 404);
  if (source.value.updatedAt !== input.base) throw changed();
  if (source.value.trashedAt) throw new ConversionError("source_trashed", "Restore the source from Trash before converting.");
  const live: Live[] = await publicPages(sourceEnv);
  const otherLive: Live[] = await publicPages(otherEnv);
  const all = [...[...drafts.values()].map(d => d.value as Draft | Post), ...live.map(p => p.post).filter(p => !drafts.has(p.id))]
    .map(p => applyParent(p, hierarchy.value))
    .map(p => ({ id: p.id, title: p.title, parentId: p.parentId ?? null,
      trashedAt: "trashedAt" in p ? p.trashedAt ?? null : null,
      createdAt: "createdAt" in p && typeof p.createdAt === "string" ? p.createdAt : "" }));
  const children = new Map<string, typeof all>();
  for (const p of withPageOrder(all, hierarchy.value.orders)) {
    const key = parentKey(p.parentId);
    children.set(key, [...(children.get(key) ?? []), p]);
  }
  for (const list of children.values()) list.sort(comparePages);
  const workspaceName = input.sourceWorkspace === "projects" ? "Projects" : "Writing";
  const empty: Listing = { objects: [], prefixes: [] };
  const pages: SubtreePage[] = [{ stored: source, parentSourceId: null, depth: 0, order: 0, history: empty }];
  const seen = new Set<string>([input.id]);
  let skippedCount = 0;
  const skip = (id: string) => {
    for (const queue = [id]; queue.length;) {
      skippedCount++;
      for (const kid of children.get(queue.pop()!) ?? []) if (!seen.has(kid.id)) { seen.add(kid.id); queue.push(kid.id); }
    }
  };
  for (let index = 0; index < pages.length; index++) {
    const parent = pages[index];
    let order = 0;
    for (const kid of children.get(parent.stored.value.id) ?? []) {
      if (seen.has(kid.id)) throw new ConversionError("invalid_hierarchy", "This page's location forms a loop. Repair the page locations before converting.");
      seen.add(kid.id);
      if (kid.trashedAt) { skip(kid.id); continue; }
      const stored = drafts.get(kid.id);
      if (!stored) throw new ConversionError("subtree_unsaved", `The child page ${titled(kid.title)} exists only as a published file. Open and save it in ${workspaceName}, then convert again.`);
      if (pages.length >= MAX_SUBTREE_PAGES) throw new ConversionError("size_limit", `This page has more than ${MAX_SUBTREE_PAGES - 1} child pages. Convert smaller branches or use an export/import workflow.`, 413);
      pages.push({ stored, parentSourceId: parent.stored.value.id, depth: parent.depth + 1, order: order++, history: empty });
    }
  }
  for (const page of pages) page.history = await listObjects(sourceEnv.WRITING, revisionPrefix(page.stored.value.id), MAX_REVISIONS);
  const ids = new Set(pages.map(p => p.stored.value.id));
  const research = await listObjects(sourceEnv.WRITING, "research/", MAX_PAGES);
  const linkedResearch: ResearchItem[] = [];
  const collections: string[] = [];
  for (const item of research.objects) {
    const record = await readObject<ResearchItem>(sourceEnv.WRITING, item.key);
    if (!record || record.etag !== item.etag) throw changed();
    const r = record.value;
    if (r.kind === "collection") {
      if (r.rules?.include?.some(id => ids.has(id)) || (r.pageId && ids.has(r.pageId))) collections.push(String(r.title ?? ""));
      continue;
    }
    if (!r.pageId || !ids.has(r.pageId)) continue;
    if (!/^[\w-]{8,80}$/.test(r.id) || item.key !== `research/${r.id}.json`) throw new ConversionError("invalid_research", "A linked research record has an invalid identity. Repair it before copying.");
    try { cleanResearchItem(r, r.id, r.updatedAt, r); }
    catch { throw new ConversionError("invalid_research", "A linked research record cannot be safely copied. Repair it before copying."); }
    linkedResearch.push(r);
  }
  const folders = await readFolders(sourceEnv.WRITING);
  const folderNames: Record<string, string> = {};
  for (const id of ids) {
    const folder = folders?.value.folders.find(f => f.id === folders.value.assignments[id]);
    if (folder && typeof folder.name === "string") folderNames[id] = folder.name;
  }
  const targetWorkspace: ConversionWorkspace = input.sourceWorkspace === "projects" ? "writing" : "projects";
  const urls = new Map<string, string>();
  // Source workspace last so it wins: that is the page a reader of the source reaches.
  for (const p of otherLive) { const url = publicUrl(p.post, targetWorkspace); if (url) urls.set(p.post.id, url); }
  for (const p of live) { const url = publicUrl(p.post, input.sourceWorkspace); if (url) urls.set(p.post.id, url); }
  return { pages, linkedResearch, collections, skippedCount, folderNames, urls,
    titles: new Map(all.map(p => [p.id, p.title])),
    /** Published destination IDs; the guard re-checks them before the reveal. */
    targetIds: new Set(otherLive.map(p => p.post.id)),
    guard: await fingerprint({
      version: 2,
      hierarchy: hierarchy.etag ?? null,
      drafts: [...drafts.values()].map(d => [d.value.id, d.etag]),
      live: live.map(p => [p.post.id, p.fingerprint]), otherLive: otherLive.map(p => [p.post.id, p.fingerprint]),
      research: research.objects, folders: folders?.etag ?? null,
      histories: pages.map(p => [p.stored.value.id, p.history.objects]),
    }) };
}

type PlanPage = {
  sourceId: string;
  targetId: string;
  parentTargetId: string | null;
  depth: number;
  /** createdAt/updatedAt of the copy; encodes sibling order (newer sorts first). */
  at: string;
  source: Draft;
  revisions: { at: string; value: Draft; metadata: Record<string, string> }[];
};
type PlanV2 = {
  version: 2;
  input: ConversionInput;
  token: string;
  at: string;
  guard: string;
  /** Root first, then breadth-first in source sibling order. */
  pages: PlanPage[];
  research: { source: ResearchItem; targetId: string; pageTargetId: string }[];
  map: { pages: Record<string, string>; links: Record<string, string>; polls: Record<string, string> };
  /** Source page ID to its source folder name. */
  folders: Record<string, string>;
  collections: string[];
  skippedCount: number;
};

const pageContext = (page: PlanPage, historical: boolean) => `${historical ? "A saved revision of " : ""}${titled(page.source.title)}`;

function pageCopyV2(plan: PlanV2, page: PlanPage, source: Draft, target: ConversionWorkspace, historical = false): Draft {
  const copy = rewrite(source, { context: pageContext(page, historical), ...plan.map });
  // Keep project metadata even in Writing (see draftCopy).
  if (target === "projects") copy.kind = "project";
  else delete copy.kind;
  delete copy.publicationReceipt;
  return { ...copy, id: page.targetId, creationRequestId: plan.token, parentId: page.parentTargetId,
    slug: "", status: "draft", publishAt: null, publishedAt: null, liveSlug: null,
    redirectFrom: [], publishedFingerprint: null, trashedAt: null, dirty: true,
    createdAt: historical ? source.createdAt : page.at, updatedAt: historical ? source.updatedAt : page.at };
}

function researchCopyV2(plan: PlanV2, item: PlanV2["research"][number]): ResearchItem {
  const page = plan.pages.find(p => p.targetId === item.pageTargetId)!;
  const copy = rewrite(item.source, { context: "Linked research", ...plan.map });
  return { ...copy, id: item.targetId, pageId: item.pageTargetId,
    // Keep an existing stale-source warning; only remap a previously current link.
    sourceUpdatedAt: copy.sourceUpdatedAt === page.source.updatedAt ? page.at : copy.sourceUpdatedAt };
}

async function readFolders(bucket: R2Bucket) {
  try {
    const stored = await readObject<Folders>(bucket, FOLDERS_KEY);
    if (!stored || !Array.isArray(stored.value.folders) || !isObject(stored.value.assignments)) return null;
    return stored;
  } catch { return null; }
}
const folderNamed = (folders: Folders, name: string) =>
  folders.folders.find(f => typeof f?.name === "string" && f.name.toLowerCase() === name.toLowerCase());

/** Assign not-yet-visible copies to the same-named destination folder. Never moves a copy that is already placed. */
async function placeInFolders(bucket: R2Bucket, plan: PlanV2, pending: Set<string>) {
  if (!plan.pages.some(p => plan.folders[p.sourceId] && pending.has(p.targetId))) return;
  for (let attempt = 0; attempt < 5; attempt++) {
    const stored = await readFolders(bucket);
    if (!stored) return;
    const next: Folders = { folders: stored.value.folders, assignments: { ...stored.value.assignments } };
    let changed = false;
    for (const page of plan.pages) {
      const name = plan.folders[page.sourceId];
      const folder = name && pending.has(page.targetId) ? folderNamed(next, name) : undefined;
      if (!folder || Object.hasOwn(next.assignments, page.targetId)) continue;
      next.assignments[page.targetId] = folder.id;
      changed = true;
    }
    if (!changed) return;
    const saved = await bucket.put(FOLDERS_KEY, JSON.stringify(next), {
      onlyIf: { etagMatches: stored.etag }, httpMetadata: { contentType: "application/json" } });
    if (saved) return;
  }
  throw new ConversionError("copy_incomplete", "Folders changed repeatedly while the copy was being placed. Retry the same saved version to finish; the source is unchanged.", 503);
}

async function buildPlan(sourceBucket: R2Bucket, state: Awaited<ReturnType<typeof subtreeState>>, input: ConversionInput, token: string): Promise<PlanV2> {
  const at = new Date().toISOString();
  const pagesMap: Record<string, string> = {};
  for (const page of state.pages) pagesMap[page.stored.value.id] = (await fingerprint([token, "page", page.stored.value.id])).slice(0, 12);
  if (new Set(Object.values(pagesMap)).size !== state.pages.length) throw conflict();
  let size = byteLength(JSON.stringify(state.linkedResearch));
  const pages: PlanPage[] = [];
  for (const page of state.pages) {
    const id = page.stored.value.id;
    const revisions: PlanPage["revisions"] = [];
    size += byteLength(JSON.stringify(page.stored.value));
    for (const item of page.history.objects) {
      const revAt = item.key.slice(revisionPrefix(id).length, -5);
      if (!item.key.endsWith(".json") || !ISO.test(revAt) || !Number.isFinite(Date.parse(revAt))) throw new ConversionError("invalid_history", "A revision has an unsupported timestamp. Repair the history before converting.");
      const revision = await readObject<Draft>(sourceBucket, item.key);
      if (!revision || revision.etag !== item.etag) throw changed();
      validateDraft(revision.value, id);
      size += byteLength(JSON.stringify(revision.value));
      if (size > MAX_PLAN_BYTES - 100000) throw new ConversionError("size_limit", "These pages, their history and linked research exceed the 12 MiB conversion limit. Convert a smaller branch or use an export/import workflow.", 413);
      revisions.push({ at: revAt, value: revision.value, metadata: revision.metadata });
    }
    if (size > MAX_PLAN_BYTES - 100000) throw new ConversionError("size_limit", "These pages, their history and linked research exceed the 12 MiB conversion limit. Convert a smaller branch or use an export/import workflow.", 413);
    pages.push({ sourceId: id, targetId: pagesMap[id], parentTargetId: page.parentSourceId ? pagesMap[page.parentSourceId] : null, depth: page.depth,
      // Root keeps the plan time; children step back 1 ms per sibling so the copies sort like the source.
      at: new Date(Date.parse(at) - (page.depth ? page.order + 1 : 0)).toISOString(), source: page.stored.value, revisions });
  }
  // Scan every copied value once to learn which outside pages and polls it uses.
  const found = { pages: new Set<string>(), polls: new Set<string>() };
  const scan = (value: unknown, context: string) => rewrite(value, { context, pages: pagesMap, links: {}, polls: {}, found });
  for (const page of pages) {
    scan(page.source, pageContext(page, false));
    for (const rev of page.revisions) scan(rev.value, pageContext(page, true));
  }
  for (const item of state.linkedResearch) scan(item, "Linked research");
  const links: Record<string, string> = {}, missing: string[] = [];
  for (const id of [...found.pages].sort()) {
    const url = state.urls.get(id);
    if (url) links[id] = url;
    else missing.push(state.titles.get(id) ?? `Unknown page ${id.slice(0, 32)}`);
  }
  if (missing.length) {
    throw new ConversionError("unsafe_reference", `This copy links to pages that are private or unpublished and are not part of the copy: ${quoteTitles(missing)}. Page IDs differ between workspaces, so these links cannot be kept. Publish those pages, move them under this page, or remove the links; then save and convert again. The original is unchanged.`);
  }
  const polls: Record<string, string> = {};
  for (const id of [...found.polls].sort()) polls[id] = (await fingerprint([token, "poll", id])).slice(0, 24);
  const research: PlanV2["research"] = [];
  for (const source of state.linkedResearch) {
    research.push({ source, targetId: `copy-${(await fingerprint([token, source.id])).slice(0, 32)}`, pageTargetId: pagesMap[source.pageId!] });
  }
  return { version: 2, input, token, at, guard: state.guard, pages, research, map: { pages: pagesMap, links, polls },
    folders: state.folderNames, collections: state.collections, skippedCount: state.skippedCount };
}

function planNotices(plan: PlanV2, target: ConversionWorkspace, folders: Folders | null) {
  const name = target === "projects" ? "Projects" : "Writing";
  const out = [
    "The source, its live URL, schedule, votes, and incoming links remain unchanged.",
    "The copy is an unpublished draft with no URL or schedule. Linked notes and excerpts are copied with new identities.",
    "Uploaded media URLs are shared, not duplicated. Saved revisions are copied; the editor undo stack is not. Normal revision retention still applies.",
  ];
  const children = plan.pages.length - 1;
  if (children) out.push(`${children} child ${children === 1 ? "page was" : "pages were"} copied with their nesting and order.`);
  if (plan.skippedCount) out.push(`${plan.skippedCount} trashed child ${plan.skippedCount === 1 ? "page was" : "pages were"} left out, with anything under ${plan.skippedCount === 1 ? "it" : "them"}.`);
  const polls = Object.keys(plan.map.polls).length;
  if (polls) out.push(`${polls} ${polls === 1 ? "poll was" : "polls were"} copied with new IDs and zero votes.`);
  const links = Object.keys(plan.map.links).length;
  if (links) out.push(`Links to ${links} published ${links === 1 ? "page" : "pages"} outside the copy now use ${links === 1 ? "its" : "their"} public URL.`);
  if (plan.collections.length) out.push(`Saved collections stay with the source and were not changed: ${quoteTitles(plan.collections)}. Collections cannot list pages from another workspace; add the copy to a ${name} collection if needed.`);
  const placed = new Set<string>(), missing = new Set<string>();
  for (const page of plan.pages) {
    const folder = plan.folders[page.sourceId];
    if (!folder) continue;
    const match = folders ? folderNamed(folders, folder) : undefined;
    if (match && folders?.assignments[page.targetId] === match.id) placed.add(match.name);
    else if (!match) missing.add(folder);
  }
  if (placed.size) out.push(`Placed in the same-named ${name} ${placed.size === 1 ? "folder" : "folders"}: ${quoteTitles([...placed])}.`);
  if (missing.size) out.push(`${name} has no folder named ${quoteTitles([...missing])}, so those copies are not in a folder.`);
  return out;
}

async function convertDocumentV2(env: AdminEnv, input: ConversionInput): Promise<ConversionResult> {
  const targetWorkspace: ConversionWorkspace = input.sourceWorkspace === "projects" ? "writing" : "projects";
  const sourceEnv = input.sourceWorkspace === "projects" ? projectEnvironment(env) : env;
  const targetEnv = targetWorkspace === "projects" ? projectEnvironment(env) : env;
  const bucket = targetEnv.WRITING;
  const digest = await fingerprint(["document-conversion-v2", input.sourceWorkspace, input.id, input.base]);
  const token = `conversion-v2:${digest}`;
  const planKey = `conversions/v2/${digest}/plan.json`, revealKey = `conversions/v2/${digest}/reveal.json`, doneKey = `conversions/v2/${digest}/complete.json`;
  const owned = (plan: PlanV2) => plan.version === 2 && plan.token === token && JSON.stringify(plan.input) === JSON.stringify(input) &&
    plan.pages[0]?.sourceId === input.id && plan.pages[0].parentTargetId === null;

  /** The root is written last, so its presence means every page is visible. */
  const result = async (plan: PlanV2, replayed: boolean): Promise<ConversionResult | null> => {
    const root = plan.pages[0];
    const existing = await readObject<Draft>(bucket, currentKey(root.targetId));
    if (!existing) {
      if (await bucket.head(doneKey)) throw new ConversionError("destination_removed", "This saved version was already converted, but the copy was deleted. Restore it from Trash or save a new source version to create another copy.");
      return null;
    }
    if (existing.value.creationRequestId !== token || existing.value.id !== root.targetId) throw conflict();
    await writeOnce(bucket, doneKey, { version: 2, targetId: root.targetId, token }, { conversion: token });
    const warnings = planNotices(plan, targetWorkspace, (await readFolders(bucket))?.value ?? null);
    try {
      const at = new Date().toISOString();
      await bucket.put("meta/pulse", JSON.stringify({ at, id: root.targetId }), { customMetadata: { at, id: root.targetId } });
    } catch { warnings.push("The copy was saved, but workspace refresh failed. Refresh the destination list manually."); }
    return { post: existing.value, source: input, targetWorkspace, replayed, notices: warnings,
      revisionCount: plan.pages.reduce((n, p) => n + p.revisions.length, 0), researchCount: plan.research.length,
      pageCount: plan.pages.length, pollCount: Object.keys(plan.map.polls).length,
      linkCount: Object.keys(plan.map.links).length, skippedCount: plan.skippedCount };
  };

  try {
    let stored = await readObject<PlanV2>(bucket, planKey, MAX_PLAN_BYTES);
    if (stored) {
      if (!owned(stored.value)) throw conflict();
      const completed = await result(stored.value, true);
      if (completed) return completed;
    }
    // Once revealing has started, finish the immutable plan; never re-check the source.
    if (!stored || !await bucket.head(revealKey)) {
      const state = await subtreeState(sourceEnv, targetEnv, input);
      if (stored && state.guard !== stored.value.guard) throw changed();
      if (!stored) {
        const plan = await buildPlan(sourceEnv.WRITING, state, input, token);
        // Validate every copy before reserving anything in the destination.
        for (const page of plan.pages) {
          pageCopyV2(plan, page, page.source, targetWorkspace);
          for (const rev of page.revisions) pageCopyV2(plan, page, rev.value, targetWorkspace, true);
        }
        for (const item of plan.research) researchCopyV2(plan, item);
        const text = JSON.stringify(plan);
        if (byteLength(text) > MAX_PLAN_BYTES) throw new ConversionError("size_limit", "These pages and their history exceed the 12 MiB conversion limit.", 413);
        // Another request may be planning the same deterministic copy; the first plan wins.
        const saved = await bucket.put(planKey, text, { onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } });
        stored = saved ? { value: plan, etag: saved.etag, metadata: {} } : await readObject<PlanV2>(bucket, planKey, MAX_PLAN_BYTES);
        if (!stored || !owned(stored.value) || stored.value.guard !== state.guard) throw changed();
      }
      const plan = stored.value;
      const completed = await result(plan, true);
      if (completed) return completed;
      const hierarchy = await readHierarchy(targetEnv);
      const orders = Object.entries(hierarchy.value.orders ?? {});
      for (const page of plan.pages) {
        const id = page.targetId;
        if (Object.hasOwn(hierarchy.value.parents, id) || Object.values(hierarchy.value.parents).includes(id) ||
          orders.some(([parent, ids]) => parent === id || ids.includes(id)) ||
          await bucket.head(`scheduled/${id}`) || await bucket.head(`indexes/private/${id}.json`) ||
          state.targetIds.has(id)) throw conflict();
        const allowed = new Set(page.revisions.map(r => `${revisionPrefix(id)}${r.at}.json`));
        for (const object of (await listObjects(bucket, `drafts/${id}/`, MAX_REVISIONS + 2)).objects) {
          if (object.key === currentKey(id)) continue; // The create-only reveal resolves this race.
          if (!allowed.has(object.key)) throw conflict();
        }
      }
      for (const page of plan.pages) {
        for (const rev of page.revisions) {
          await writeOnce(bucket, `${revisionPrefix(page.targetId)}${rev.at}.json`, pageCopyV2(plan, page, rev.value, targetWorkspace, true), { ...rev.metadata, conversion: token });
        }
      }
      for (const item of plan.research) {
        const copy = researchCopyV2(plan, item);
        copy.sourceFingerprint = await publishedFingerprint(copy.body) ?? undefined;
        await writeOnce(bucket, `research/${item.targetId}.json`, copy, { conversion: token, conversionPage: item.pageTargetId });
      }
      // Detect saves, moves, pruning, research or folder changes before the first page becomes visible.
      if ((await subtreeState(sourceEnv, targetEnv, input)).guard !== plan.guard) throw changed();
      await writeOnce(bucket, revealKey, { version: 2, token }, { conversion: token });
    }
    if (!stored) throw changed();
    const plan = stored.value;
    const pending = new Set<string>();
    for (const page of plan.pages) if (!await bucket.head(currentKey(page.targetId))) pending.add(page.targetId);
    await placeInFolders(bucket, plan, pending);
    // Deepest first; the root (depth 0, first in the plan) is always last.
    const order = plan.pages.map((page, index) => ({ page, index })).sort((a, b) => b.page.depth - a.page.depth || a.index - b.index);
    let createdRoot = false;
    for (const { page } of order) {
      const copy = pageCopyV2(plan, page, page.source, targetWorkspace);
      const created = await bucket.put(currentKey(page.targetId), JSON.stringify(copy), {
        onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" },
        customMetadata: { conversion: token, title: copy.title.slice(0, 200), status: "draft", updatedAt: copy.updatedAt },
      });
      if (created) { if (page.depth === 0) createdRoot = true; continue; }
      const existing = await readObject<Draft>(bucket, currentKey(page.targetId));
      if (!existing || existing.value.creationRequestId !== token || existing.value.id !== page.targetId) throw conflict();
    }
    const answer = await result(plan, !createdRoot);
    if (!answer) throw new ConversionError("copy_incomplete", "The copy could not be confirmed. Retry the same saved version; no original was changed.", 503);
    return answer;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Includes unknown write outcomes. Never roll back: a concurrent retry or user
    // may already own/edit the copy. Create-only retries recover the exact plan.
    throw new ConversionError("copy_incomplete", "Conversion could not be confirmed. Retry the same saved source version to resume or find its copy. Nothing in the source was changed.", 503);
  }
}

/**
 * Same source workspace/id/base always yields the same operation and destination:
 * a v1 plan already reserved for this input is replayed by v1, otherwise v2 runs.
 */
export async function convertDocument(env: AdminEnv, value: unknown): Promise<ConversionResult> {
  const input = parseConversionInput(value);
  if (env.contentKind) throw new ConversionError("invalid_namespace", "Call the root /api/admin/convert endpoint with the unscoped environment.", 400);
  const targetEnv = input.sourceWorkspace === "writing" ? projectEnvironment(env) : env;
  const v1 = await fingerprint(["document-conversion-v1", input.sourceWorkspace, input.id, input.base]);
  if (await targetEnv.WRITING.head(`conversions/v1/${v1}/plan.json`)) return convertDocumentV1(env, input);
  return convertDocumentV2(env, input);
}
