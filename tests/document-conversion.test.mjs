import test from "node:test";
import assert from "node:assert/strict";
import { convertDocument, parseConversionInput } from "../cms/server/convert.ts";
import { onRequestPost } from "../functions/api/admin/convert.ts";
import { onRequestGet as listResearch } from "../functions/api/admin/research/index.ts";
import { projectEnvironment } from "../cms/server/project-environment.ts";

class Bucket {
  records = new Map(); serial = 0; beforePut;
  async put(key, value, options = {}) {
    this.beforePut?.(key, value);
    if (options.onlyIf?.etagDoesNotMatch === "*" && this.records.has(key)) return null;
    if (options.onlyIf?.etagMatches !== undefined && this.records.get(key)?.etag !== options.onlyIf.etagMatches) return null;
    const text = String(value), etag = `etag-${++this.serial}`;
    this.records.set(key, { text, etag, metadata: options.customMetadata ?? {} });
    return { key, etag };
  }
  async get(key) {
    const record = this.records.get(key);
    return record ? { key, etag: record.etag, size: Buffer.byteLength(record.text), customMetadata: record.metadata,
      text: async () => record.text, json: async () => JSON.parse(record.text) } : null;
  }
  head(key) { return this.get(key); }
  async list({ prefix = "", delimiter } = {}) {
    const objects = [], prefixes = new Set();
    for (const [key, record] of [...this.records].sort()) {
      if (!key.startsWith(prefix)) continue;
      const tail = key.slice(prefix.length);
      if (delimiter && tail.includes(delimiter)) { prefixes.add(prefix + tail.split(delimiter)[0] + delimiter); continue; }
      objects.push({ key, etag: record.etag, size: Buffer.byteLength(record.text), customMetadata: record.metadata });
    }
    return { objects, delimitedPrefixes: [...prefixes], truncated: false };
  }
}
const at = "2026-11-06T10:00:00.000Z";
const draft = (extra = {}) => ({ id: "abcdefghijkl", title: "Study", slug: "study", dek: "A real project", tags: ["Design"], body: "Some words.", icon: "📓", authors: [{ name: "Writer" }], fonts: null,
  page: true, ogImage: null, cover: { src: "/media/2026/abcdefghijkl-200x200.webp", width: 200, height: 200, alt: "Sketch" }, status: "published", pinned: true, publishedAt: at, publishAt: null, liveSlug: "study", redirectFrom: ["old-study"], createdAt: at, updatedAt: at, dirty: false,
  ...extra });
const input = (extra = {}) => ({ version: 1, sourceWorkspace: "writing", id: "abcdefghijkl", base: at, ...extra });
async function setup(t, source = draft(), workspace = "writing") {
  const bucket = new Bucket();
  const prefix = workspace === "projects" ? "workspaces/projects/" : "";
  await bucket.put(`${prefix}drafts/${source.id}/current.json`, JSON.stringify(source));
  t.mock.method(globalThis, "fetch", async () => Response.json([]));
  return { env: { WRITING: bucket, GITHUB_TOKEN: "test-only", GITHUB_REPO: "test/repo", GITHUB_BRANCH: "test" }, bucket, prefix };
}

test("conversion validates its namespace, identity and optimistic version", async t => {
  const { env } = await setup(t);
  for (const value of [null, {}, input({ id: "../private" }), input({ sourceWorkspace: "other" }), { ...input(), destination: "arbitrary" }]) assert.throws(() => parseConversionInput(value));
  await assert.rejects(convertDocument(env, input({ base: "2026-11-05T10:00:00.000Z" })), error => error.code === "source_changed");
  await assert.rejects(convertDocument({ ...env, contentKind: "projects" }, input()), error => error.code === "invalid_namespace");
});

test("copy preserves content, media, metadata, history and source; retry is idempotent", async t => {
  const source = draft({ project: { role: "Engineer", timeframe: "2026", tools: ["TypeScript"], links: [], outcomes: [], featured: true, order: 1 } });
  const { env, bucket } = await setup(t, source);
  await bucket.put(`drafts/${source.id}/rev/${at}.json`, JSON.stringify(source), { customMetadata: { label: "Before change", words: "2" } });
  const original = bucket.records.get(`drafts/${source.id}/current.json`).text;
  const [first, second] = await Promise.all([convertDocument(env, input()), convertDocument(env, input())]);
  assert.equal(first.post.id, second.post.id);
  assert.equal(first.targetWorkspace, "projects");
  assert.equal(first.post.kind, "project");
  for (const key of ["title", "body", "dek", "cover", "authors", "icon", "project", "fonts", "tags"]) assert.deepEqual(first.post[key], source[key]);
  assert.equal(first.post.status, "draft"); assert.equal(first.post.liveSlug, null); assert.equal(first.post.publishAt, null);
  assert.equal(first.revisionCount, 1);
  const revision = await bucket.get(`workspaces/projects/drafts/${first.post.id}/rev/${at}.json`);
  assert.equal(revision.customMetadata.label, "Before change");
  assert.equal((await revision.json()).body, source.body);
  assert.equal(bucket.records.get(`drafts/${source.id}/current.json`).text, original);
  assert.equal((await convertDocument(env, input())).replayed, true);
});

test("Project to Writing keeps dormant project properties for a later roundtrip", async t => {
  const source = draft({ kind: "project", project: { role: "Engineer", tools: ["React"] } });
  const { env } = await setup(t, source, "projects");
  const result = await convertDocument(env, input({ sourceWorkspace: "projects" }));
  assert.equal(result.targetWorkspace, "writing"); assert.equal(result.post.kind, undefined);
  assert.deepEqual(result.post.project, source.project);
  assert.equal(result.post.body, source.body);
});

test("incomplete writes expose no draft and a retry resumes staged history", async t => {
  const source = draft();
  const { env, bucket } = await setup(t, source);
  await bucket.put(`drafts/${source.id}/rev/${at}.json`, JSON.stringify(source));
  bucket.beforePut = key => { if (/^workspaces\/projects\/drafts\/.+\/current.json$/.test(key)) throw new Error("Network lost"); };
  await assert.rejects(convertDocument(env, input()), error => error.code === "copy_incomplete");
  assert.equal([...bucket.records.keys()].filter(k => /^workspaces\/projects\/drafts\/.+\/current.json$/.test(k)).length, 0);
  bucket.beforePut = undefined;
  assert.equal((await convertDocument(env, input())).revisionCount, 1);
});

test("a saved destination is never overwritten by a retry", async t => {
  const { env, bucket } = await setup(t);
  const result = await convertDocument(env, input());
  const key = `workspaces/projects/drafts/${result.post.id}/current.json`;
  await bucket.put(key, JSON.stringify({ ...result.post, title: "Edited copy" }));
  assert.equal((await convertDocument(env, input())).post.title, "Edited copy");
  await bucket.put(key, JSON.stringify({ ...result.post, creationRequestId: "someone-else" }));
  await assert.rejects(convertDocument(env, input()), error => error.code === "destination_conflict");
});

test("private references and pending media fail before destination writes", async t => {
  const { env, bucket } = await setup(t);
  await bucket.put("drafts/mnopqrstuvwx/current.json", JSON.stringify(draft({ id: "mnopqrstuvwx", title: "Private notes", status: "draft", liveSlug: null })));
  for (const body of ["[Private](#page=mnopqrstuvwx)", "[Pending media: file.png]", "<div data-poll='odd'>Poll</div>", "[Encoded](%23page=mnopqrstuvwx)"]) {
    await bucket.put("drafts/abcdefghijkl/current.json", JSON.stringify(draft({ body })));
    await assert.rejects(convertDocument(env, input()), error => ["unsafe_reference", "unsafe_media"].includes(error.code));
  }
  await bucket.put("drafts/abcdefghijkl/current.json", JSON.stringify(draft({ body: "[Private](#page=mnopqrstuvwx)" })));
  await assert.rejects(convertDocument(env, input()), error => error.code === "unsafe_reference" && error.message.includes('"Private notes"'));
  assert.equal([...bucket.records.keys()].some(key => key.startsWith("workspaces/projects/")), false);
});

test("conversion API requires authenticated same-origin admin writes", async t => {
  const { env } = await setup(t);
  const request = new Request("https://site.test/api/admin/convert", { method: "POST", body: JSON.stringify(input()), headers: { "Content-Type": "application/json" } });
  assert.equal((await onRequestPost({ env, request, data: {} })).status, 401);
  assert.equal((await onRequestPost({ env, request, data: { email: "test@example.test" } })).status, 403);
});

const note = (extra = {}) => ({ id: 'review-note-1', kind: 'review', title: 'Check the explanation',
  body: '[This page](#page=abcdefghijkl)', pageId: 'abcdefghijkl', blockId: 'block-12345',
  sourceUpdatedAt: at, resolved: false, createdAt: at, updatedAt: at, ...extra });

test('linked notes, excerpts and captures keep their content and block references in either direction', async t => {
  for (const workspace of ['writing', 'projects']) {
    const { env, bucket, prefix } = await setup(t, draft(), workspace);
    const originals = ['review', 'excerpt', 'capture'].map(kind => note({ id: `${kind}-note-123`, kind }));
    for (const item of originals) await bucket.put(`${prefix}research/${item.id}.json`, JSON.stringify(item));
    const result = await convertDocument(env, input({ sourceWorkspace: workspace }));
    assert.equal(result.researchCount, 3);
    const target = workspace === 'writing' ? projectEnvironment(env) : env;
    const copied = (await (await listResearch({ env: target })).json()).items;
    assert.equal(copied.length, 3);
    for (const original of originals) {
      const copy = copied.find(item => item.kind === original.kind);
      assert.notEqual(copy.id, original.id);
      for (const key of ['title', 'blockId', 'resolved', 'createdAt', 'updatedAt']) assert.equal(copy[key], original[key]);
      assert.equal(copy.pageId, result.post.id);
      assert.equal(copy.body, `[This page](#page=${result.post.id})`);
      assert.equal(copy.sourceUpdatedAt, result.post.updatedAt);
      assert.deepEqual(await (await bucket.get(`${prefix}research/${original.id}.json`)).json(), original);
    }
    assert.equal((await convertDocument(env, input({ sourceWorkspace: workspace }))).replayed, true);
    assert.equal((await (await listResearch({ env: target })).json()).items.length, 3);
  }
});

test('interrupted copies keep staged research invisible; retry reveals one complete copy', async t => {
  const { env, bucket } = await setup(t);
  await bucket.put('research/review-note-1.json', JSON.stringify(note()));
  bucket.beforePut = key => { if (/^workspaces\/projects\/drafts\/.+\/current.json$/.test(key)) throw new Error('Disconnected'); };
  await assert.rejects(convertDocument(env, input()), error => error.code === 'copy_incomplete');
  const target = projectEnvironment(env);
  assert.equal((await (await listResearch({ env: target })).json()).items.length, 0);
  assert.equal([...bucket.records.keys()].filter(k => k.startsWith('workspaces/projects/research/')).length, 1);
  bucket.beforePut = undefined;
  const completed = await convertDocument(env, input());
  assert.equal(completed.researchCount, 1);
  const copied = (await (await listResearch({ env: target })).json()).items[0];
  await target.WRITING.put(`research/${copied.id}.json`, JSON.stringify({ ...copied, body: 'Edited after conversion' }));
  await convertDocument(env, input());
  assert.equal((await (await target.WRITING.get(`research/${copied.id}.json`)).json()).body, 'Edited after conversion');
});

test('research changed during staging prevents visibility without deleting source or staged recovery data', async t => {
  const { env, bucket } = await setup(t);
  await bucket.put('research/review-note-1.json', JSON.stringify(note()));
  bucket.beforePut = key => {
    if (key.startsWith('workspaces/projects/research/')) {
      const original = bucket.records.get('research/review-note-1.json');
      bucket.records.set('research/review-note-1.json', { ...original, text: JSON.stringify(note({ body: 'New review' })), etag: 'changed' });
    }
  };
  await assert.rejects(convertDocument(env, input()), error => error.code === 'source_changed');
  assert.equal((await (await listResearch({ env: projectEnvironment(env) })).json()).items.length, 0);
  assert.equal((await (await bucket.get('research/review-note-1.json')).json()).body, 'New review');
});

test('cross-page private research links fail; collection membership is reported, not copied', async t => {
  {
    const { env, bucket } = await setup(t);
    await bucket.put('research/review-note-1.json', JSON.stringify(note({ body: '[Other](#page=mnopqrstuvwx)' })));
    await assert.rejects(convertDocument(env, input()), error => error.code === 'unsafe_reference');
    assert.equal([...bucket.records.keys()].some(key => key.startsWith('workspaces/projects/')), false);
  }
  const { env, bucket } = await setup(t);
  const collection = note({ id: 'collection-12345', kind: 'collection', title: 'Best work', pageId: undefined, rules: { include: ['abcdefghijkl', 'mnopqrstuvwx'] } });
  await bucket.put(`research/${collection.id}.json`, JSON.stringify(collection));
  const before = bucket.records.get(`research/${collection.id}.json`).text;
  const result = await convertDocument(env, input());
  assert.equal(result.researchCount, 0);
  assert.ok(result.notices.some(n => n.includes('"Best work"')));
  assert.equal(bucket.records.get(`research/${collection.id}.json`).text, before);
  assert.equal([...bucket.records.keys()].some(k => k.startsWith('workspaces/projects/research/')), false);
});

/* ── v2: subtrees, references, polls, folders ─────────────────────────── */

const ROOT = "abcdefghijkl";
const page = (id, extra = {}) => draft({ id, title: `Page ${id.slice(0, 4)}`, slug: "", status: "draft", liveSlug: null, publishedAt: null, redirectFrom: [], ...extra });
const targetDrafts = bucket => [...bucket.records.keys()].filter(k => /^workspaces\/projects\/drafts\/[a-z0-9]+\/current\.json$/.test(k))
  .map(k => JSON.parse(bucket.records.get(k).text));
const snapshot = bucket => new Map([...bucket.records].filter(([k]) => !k.startsWith("workspaces/projects/")).map(([k, r]) => [k, r.text]));
const live = (id, slug, extra = "") => `---\nid: ${JSON.stringify(id)}\ntitle: "Public page"\nslug: ${JSON.stringify(slug)}\npublishedAt: ${JSON.stringify(at)}\n${extra}---\n\nPublic body.\n`;
/** GitHub stand-in: one published Writing page. */
function publish(t, files) {
  globalThis.fetch.mock?.restore();
  t.mock.method(globalThis, "fetch", async url => {
    const path = decodeURIComponent(new URL(String(url)).pathname).replace(/^\/repos\/test\/repo\/contents\//, "");
    if (Object.hasOwn(files, path)) return Response.json(Object.keys(files[path]).map(name => ({ name, path: `${path}/${name}`, type: "file" })));
    const dir = path.slice(0, path.lastIndexOf("/")), name = path.slice(path.lastIndexOf("/") + 1);
    if (files[dir]?.[name]) return Response.json({ content: Buffer.from(files[dir][name]).toString("base64") });
    return Response.json([]);
  });
}
const doc = (body, content) => ({ version: 1, markdown: body, doc: { type: "doc", content } });

/**
 * root ── A ── G
 *      ├─ B
 *      ├─ C
 *      ├─ F (hierarchy override; stored parentId is null)
 *      └─ D (trashed) ── E
 * Source order override for root: C, A, F, B.
 */
async function tree(t) {
  const ctx = await setup(t, page(ROOT, { title: "Root" }));
  const { bucket } = ctx;
  const ids = { A: "aaaaaaaaaaaa", B: "bbbbbbbbbbbb", C: "cccccccccccc", D: "dddddddddddd", E: "eeeeeeeeeeee", F: "ffffffffffff", G: "gggggggggggg" };
  const put = p => bucket.put(`drafts/${p.id}/current.json`, JSON.stringify(p));
  await put(page(ids.A, { title: "A", parentId: ROOT, createdAt: "2026-01-01T00:00:00.000Z" }));
  await put(page(ids.B, { title: "B", parentId: ROOT, createdAt: "2026-01-02T00:00:00.000Z" }));
  await put(page(ids.C, { title: "C", parentId: ROOT, createdAt: "2026-01-03T00:00:00.000Z" }));
  await put(page(ids.D, { title: "D", parentId: ROOT, trashedAt: at }));
  await put(page(ids.E, { title: "E", parentId: ids.D }));
  await put(page(ids.F, { title: "F", parentId: null }));
  await put(page(ids.G, { title: "G", parentId: ids.A, body: "[Up](#page=abcdefghijkl)" }));
  await bucket.put(`drafts/${ids.G}/rev/${at}.json`, JSON.stringify(page(ids.G, { title: "G", parentId: ids.A, body: "Older" })), { customMetadata: { label: "Saved" } });
  await bucket.put("meta/page-hierarchy.json", JSON.stringify({ version: 1, parents: { [ids.F]: ROOT }, orders: { [ROOT]: [ids.C, ids.A, ids.D, ids.F, ids.B] } }));
  return { ...ctx, ids };
}

test("subtree copy keeps nesting, order and history, skips trashed branches, and leaves the source untouched", async t => {
  const { env, bucket, ids } = await tree(t);
  const before = snapshot(bucket);
  const result = await convertDocument(env, input());
  assert.equal(result.pageCount, 6);
  assert.equal(result.skippedCount, 2);
  assert.equal(result.revisionCount, 1);
  assert.ok(result.notices.some(n => n.includes("5 child pages")));
  assert.ok(result.notices.some(n => n.includes("2 trashed child pages")));
  const copies = targetDrafts(bucket);
  assert.equal(copies.length, 6);
  const byTitle = Object.fromEntries(copies.map(c => [c.title, c]));
  assert.equal(byTitle.Root.id, result.post.id);
  assert.equal(byTitle.Root.parentId, null);
  for (const title of ["A", "B", "C", "F"]) assert.equal(byTitle[title].parentId, result.post.id);
  assert.equal(byTitle.G.parentId, byTitle.A.id);
  assert.equal(byTitle.D, undefined); assert.equal(byTitle.E, undefined);
  for (const c of copies) { assert.equal(c.status, "draft"); assert.notEqual(c.id, ids[c.title]); assert.equal(c.creationRequestId, result.post.creationRequestId); }
  // Internal references point at the copies.
  assert.equal(byTitle.G.body, `[Up](#page=${result.post.id})`);
  const history = JSON.parse(bucket.records.get(`workspaces/projects/drafts/${byTitle.G.id}/rev/${at}.json`).text);
  assert.equal(history.body, "Older"); assert.equal(history.parentId, byTitle.A.id);
  // Destination order matches the source without any hierarchy write.
  const { siblingIds } = await import("../cms/page-order.ts");
  assert.deepEqual(siblingIds(copies, result.post.id).map(id => copies.find(c => c.id === id).title), ["C", "A", "F", "B"]);
  assert.equal(bucket.records.has("workspaces/projects/meta/page-hierarchy.json"), false);
  assert.deepEqual(snapshot(bucket), before);
  assert.equal((await convertDocument(env, input())).replayed, true);
  assert.equal(targetDrafts(bucket).length, 6);
});

test("an interrupted subtree reveal shows no root; a retry finishes the same plan even after a source edit", async t => {
  const { env, bucket } = await tree(t);
  let reveals = 0;
  bucket.beforePut = (key) => {
    if (/^workspaces\/projects\/drafts\/.+\/current.json$/.test(key) && ++reveals === 3) throw new Error("Network lost");
  };
  await assert.rejects(convertDocument(env, input()), error => error.code === "copy_incomplete");
  const partial = targetDrafts(bucket);
  assert.equal(partial.length, 2);
  assert.ok(partial.every(p => p.parentId !== null), "the root is never visible before its children");
  // A save after the reveal started does not strand the half-visible tree.
  const current = JSON.parse(bucket.records.get(`drafts/${ROOT}/current.json`).text);
  await bucket.put(`drafts/${ROOT}/current.json`, JSON.stringify({ ...current, body: "Edited later" }));
  bucket.beforePut = undefined;
  const finished = await convertDocument(env, input());
  assert.equal(finished.replayed, false);
  assert.equal(finished.post.body, "Some words.");
  assert.equal(targetDrafts(bucket).length, 6);
  assert.equal(new Set(targetDrafts(bucket).map(d => d.id)).size, 6);
});

test("an interruption before the reveal keeps the copy hidden and a source change blocks it", async t => {
  const { env, bucket } = await tree(t);
  bucket.beforePut = key => { if (key.endsWith("/reveal.json")) throw new Error("Disconnected"); };
  await assert.rejects(convertDocument(env, input()), error => error.code === "copy_incomplete");
  assert.equal(targetDrafts(bucket).length, 0);
  bucket.beforePut = undefined;
  await bucket.put("drafts/bbbbbbbbbbbb/current.json", JSON.stringify(page("bbbbbbbbbbbb", { title: "B renamed", parentId: ROOT })));
  await assert.rejects(convertDocument(env, input()), error => error.code === "source_changed");
  assert.equal(targetDrafts(bucket).length, 0);
});

test("concurrent requests for one saved subtree produce exactly one copy", async t => {
  const { env, bucket } = await tree(t);
  const results = await Promise.all([convertDocument(env, input()), convertDocument(env, input()), convertDocument(env, input())]);
  assert.equal(new Set(results.map(r => r.post.id)).size, 1);
  assert.equal(results.filter(r => !r.replayed).length <= 1, true);
  assert.equal(targetDrafts(bucket).length, 6);
});

test("references inside the copy are remapped; published outside pages become public URLs", async t => {
  const child = "mnopqrstuvwx", outside = "pubpubpubpub";
  const body = `[@Child](#page=${child}) and [@Essay](#page=${outside})`;
  const source = page(ROOT, { title: "Root", body, editorDocument: doc(body, [{ type: "paragraph", content: [
    { type: "mention", attrs: { kind: "page", id: child, label: "Child" } }, { type: "text", text: " and " },
    { type: "mention", attrs: { kind: "page", id: outside, label: "Essay" } },
  ] }]) });
  const { env, bucket } = await setup(t, source);
  await bucket.put(`drafts/${child}/current.json`, JSON.stringify(page(child, { title: "Child", parentId: ROOT })));
  publish(t, { "content/writing": { "essay.md": live(outside, "essay") } });
  const before = snapshot(bucket);
  const result = await convertDocument(env, input());
  const copyChild = targetDrafts(bucket).find(d => d.title === "Child");
  assert.equal(result.post.body, `[@Child](#page=${copyChild.id}) and [@Essay](/writing/essay)`);
  assert.equal(result.post.editorDocument.markdown, result.post.body);
  const [first, , last] = result.post.editorDocument.doc.content[0].content;
  assert.deepEqual(first.attrs, { kind: "page", id: copyChild.id, label: "Child" });
  assert.deepEqual(last, { type: "text", text: "@Essay", marks: [{ type: "link", attrs: { href: "/writing/essay" } }] });
  assert.equal(result.linkCount, 1);
  assert.deepEqual(snapshot(bucket), before);
});

test("an outside page that is private or unknown still blocks, naming it", async t => {
  const body = "[Draft](#page=pubpubpubpub) and [Gone](#page=zzzzzzzzzzzz)";
  const { env, bucket } = await setup(t, page(ROOT, { body }));
  await bucket.put("drafts/pubpubpubpub/current.json", JSON.stringify(page("pubpubpubpub", { title: "Unreleased essay" })));
  await assert.rejects(convertDocument(env, input()), error => error.code === "unsafe_reference" &&
    error.message.includes('"Unreleased essay"') && error.message.includes("zzzzzzzzzzzz"));
  assert.equal([...bucket.records.keys()].some(key => key.startsWith("workspaces/projects/")), false);
});

test("polls get one fresh ID per source poll, consistent across pages, revisions and editor data", async t => {
  const poll = id => `<div data-poll="${id}">\n\n**Tabs or spaces?**\n\n- Tabs\n- Spaces\n\n</div>`;
  const node = id => ({ type: "poll", attrs: { pollId: id, question: "Tabs or spaces?", options: ["Tabs", "Spaces"] } });
  const body = `${poll("abc123def4")}\n\n${poll("zzz999yyy8")}`;
  const source = page(ROOT, { body, editorDocument: doc(body, [node("abc123def4"), node("zzz999yyy8")]) });
  const { env, bucket } = await setup(t, source);
  await bucket.put(`drafts/${ROOT}/rev/${at}.json`, JSON.stringify(page(ROOT, { body: poll("abc123def4") })));
  await bucket.put("drafts/mnopqrstuvwx/current.json", JSON.stringify(page("mnopqrstuvwx", { parentId: ROOT, body: poll("abc123def4") })));
  const before = snapshot(bucket);
  const result = await convertDocument(env, input());
  assert.equal(result.pollCount, 2);
  const ids = [...result.post.body.matchAll(/data-poll="([a-z0-9]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, 2);
  for (const id of ids) { assert.match(id, /^[a-z0-9]{24}$/); assert.ok(!["abc123def4", "zzz999yyy8"].includes(id)); }
  assert.deepEqual(result.post.editorDocument.doc.content.map(n => n.attrs.pollId), ids);
  assert.equal(result.post.editorDocument.markdown, result.post.body);
  const revision = JSON.parse(bucket.records.get(`workspaces/projects/drafts/${result.post.id}/rev/${at}.json`).text);
  assert.equal(revision.body, poll(ids[0]));
  const child = targetDrafts(bucket).find(d => d.parentId === result.post.id);
  assert.equal(child.body, poll(ids[0]));
  assert.ok(result.notices.some(n => n.includes("zero votes")));
  assert.deepEqual(snapshot(bucket), before);
});

test("folder placement uses the same-named destination folder, else a notice", async t => {
  {
    const { env, bucket } = await setup(t);
    await bucket.put("meta/folders.json", JSON.stringify({ folders: [{ id: "src-folder-1", name: "Case studies" }], assignments: { [ROOT]: "src-folder-1" } }));
    await bucket.put("workspaces/projects/meta/folders.json", JSON.stringify({ folders: [{ id: "dst-folder-9", name: "case studies" }], assignments: { other1234567: "dst-folder-9" } }));
    const result = await convertDocument(env, input());
    const folders = JSON.parse(bucket.records.get("workspaces/projects/meta/folders.json").text);
    assert.deepEqual(folders.assignments, { other1234567: "dst-folder-9", [result.post.id]: "dst-folder-9" });
    assert.ok(result.notices.some(n => n.includes('"case studies"')));
  }
  const { env, bucket } = await setup(t);
  await bucket.put("meta/folders.json", JSON.stringify({ folders: [{ id: "src-folder-1", name: "Case studies" }], assignments: { [ROOT]: "src-folder-1" } }));
  const result = await convertDocument(env, input());
  assert.equal(bucket.records.has("workspaces/projects/meta/folders.json"), false);
  assert.ok(result.notices.some(n => n.includes('no folder named "Case studies"')));
});

test("a plan reserved by v1 is replayed by v1 instead of creating a second copy", async t => {
  const { publishedFingerprint } = await import("../cms/published-fingerprint.ts");
  const { env, bucket } = await setup(t);
  const digest = await publishedFingerprint(JSON.stringify(["document-conversion-v1", "writing", ROOT, at]));
  const token = `conversion-v1:${digest}`, targetId = digest.slice(0, 12);
  await bucket.put(`workspaces/projects/conversions/v1/${digest}/plan.json`, JSON.stringify({ version: 1, input: input(), token, targetId, at, guard: "old", source: draft(), revisions: [], research: [] }));
  await bucket.put(`workspaces/projects/drafts/${targetId}/current.json`, JSON.stringify({ ...draft(), id: targetId, creationRequestId: token }));
  const result = await convertDocument(env, input());
  assert.equal(result.post.id, targetId);
  assert.equal(result.replayed, true);
  assert.equal([...bucket.records.keys()].some(k => k.includes("conversions/v2/")), false);
});
