# Security audit — 15 October 2026

> **Status on 4 December 2026.** Kept as the record of the October review.
> What changed since:
>
> - **SEC-08 closed.** The live rules are in `firebase/`, tested in the emulator
>   (CI and locally), and pinned to the owner's uid. A verified stranger is denied.
> - **SEC-09 reduced.** `npm audit fix` on 3 December updated Next, DOMPurify,
>   ws and others. Firebase's `@grpc/grpc-js` (Node-only, unused in the browser)
>   and Next's bundled PostCSS (build time) remain; both need major upgrades.
> - **SEC-10 closed.** Home has "Sign out of this device", which saves pending
>   edits, signs out, and removes the IndexedDB copy and every private
>   localStorage archive.
> - **SEC-11 closed for new photos.** Uploads store a token-free URL that only
>   the signed-in owner can load. The bucket held no files, so no old links exist.
> - **SEC-12 open.** The admin's report-only policy now lists every host Seneca
>   needs. Enforce it once a week of real use shows no violations.
> - **SEC-13 reduced.** A Cloudflare rate limit blocks more than 10 poll votes per
>   10 seconds from one IP on nazarene.dev. Poll endpoints also refuse ids that no
>   published post contains.


## Result

**Not yet cleared for a sensitive-data production migration.** This review found
and fixed two credential-boundary problems, private telemetry risks, an upload
session race, unbounded request reads, and a misleading production identity
stub. Fixes are local; no deployment, credential rotation, cache purge, or
production database mutation was performed.

Firebase authorization remains unverified because this checkout contains no
Firestore/Storage rules or emulator configuration, and no connected Firebase
inspection tools are available. That is a verification gap, **not evidence that
the deployed database is publicly readable**.

## Scope and method

Reviewed the Next.js static-export application, Cloudflare Pages APIs, CMS/R2
publishing boundary, public GitHub/poll/analytics endpoints, cursor Durable
Object, scheduled publisher, Seneca Firebase authentication/sync/uploads,
private browser caches, HTML rendering boundaries, telemetry, CI and package
locks. Prioritized externally reachable and sensitive-data paths rather than
claiming every UI line received an exhaustive manual review.

Used the security-and-hardening, security-best-practices, and Firebase
security-rules-auditor skills. Context7 supplied Cloudflare Access JWT and
Sentry filtering documentation. Ran native npm audits for both lockfiles and
redacted pattern scans over tracked and nonignored source/configuration.
Credential values were not printed or sent to documentation tools.

### Trust boundaries

| Boundary | Assets / threats | Evidence and limits |
|---|---|---|
| Public browser → Pages APIs | Publishing credentials, private repository metadata, resource exhaustion | Public endpoint regression tests; admin middleware checks |
| Access → admin API | Forged identity, preview-origin bypass, cross-site mutation | Server verifies issuer, audience, RS256, required claims and email; tests assert configured checks, not a live Access login |
| Firebase client → Firestore / Storage | Journals, finances, goals, receipts; cross-user reads/writes | Client session isolation reviewed and tested; deployed rules unavailable |
| Private browser → analytics | Credentials, text, error payloads, URLs | Proxy allowlist and private telemetry filtering tested |
| Authored HTML → DOM | Stored XSS and DOM clobbering | DOMPurify and rehype-sanitize boundaries reviewed; existing rendering tests included in broad suite |
| Browser persistence → another session | Unsynced private records, shared-device access | Owner switching tested; persistent storage is not encryption |
| CI / build tools → deployment | Dependency vulnerabilities, source-map disclosure, privileged CI | Dependency audit, read-only CI permissions; production artifact inspection remains required |

## Findings fixed locally

### SEC-01 — High: privileged GitHub token on a public endpoint

**Location:** `functions/api/github.ts:62` (public handler).

The endpoint accepted caller-selected repositories and used `GITHUB_TOKEN` or
`GH_TOKEN` for upstream requests. If that token could read a private repository,
anonymous callers could receive its metadata or issue titles, and responses
could be stored in public caches. This did not expose the token itself.

**Fix:** public embeds now make unauthenticated GitHub requests; repository,
format and issue identifiers are validated. Cache keys use a new namespace so
the function does not reuse former privileged responses. Private repositories
produce the ordinary fallback. Public GitHub rate limits may be reached sooner.

**Proof:** regression supplies a privileged fixture token and verifies that
neither repository nor issue requests contain Authorization. Invalid path
parameters are rejected before fetching.

**Deployment action:** purge the old `/api/github` cache at Cloudflare and review
access logs for requests targeting private repositories. A new cache namespace
cannot revoke already downloaded or browser-cached responses. There is no
evidence from this local audit that exploitation occurred.

### SEC-02 — High, deployment-dependent: analytics forwarded private headers

**Location:** `functions/ingest/[[path]].js:69`.

The proxy copied every incoming header except Cookie and Authorization. Access
JWT assertions, Access service-token headers, custom secrets and private
Referer URLs could therefore be forwarded to PostHog if present on requests.
Whether production Access attaches an assertion on this route was not verified.

**Fix:** explicit content-header allowlist; fixed upstream hosts and refused
redirects. The existing visitor-IP forwarding remains intentional analytics
behavior, not anonymous processing. Bodies are bounded while streaming.

**Proof:** tests inject Access assertions, service secrets, cookies, arbitrary
private headers and a private Referer; none reach the upstream fetch.

### SEC-03 — Medium: excessive telemetry capture surface

**Locations:** `instrumentation-client.ts`, `sentry.server.config.ts`,
`sentry.edge.config.ts`, `lib/sentry-logger.ts`, `app/providers/PostHogProvider.tsx:42`.

Sentry had full trace/profile sampling, console and AI integration hooks, and
helpers attaching prompt/response/tool payloads. Error metadata and URLs lacked
a shared privacy filter. These are capture paths, not proof that all such data
was actually transmitted; integration activation depends on runtime and SDK
settings. The installed Sentry 11 SDK defaults its new `dataCollection`
categories to enabled; the old `sendDefaultPii`/`enableLogs` options no longer
apply. This was verified against its installed types and Context7 migration
documentation.

**Fix:** private Admin/Seneca/API error events are dropped. Public error events
are rebuilt from an allowlist of stack locations; message text, request bodies,
headers, user data, breadcrumbs, contexts and query strings are omitted.
Replay integration, tracing, profiling, logs and metrics are disabled. AI helper
payload attributes were removed. All Sentry 11 sensitive collection categories
are explicitly disabled, with drop hooks for streamed spans, logs and metrics.
PostHog checks the event's own URL as well as
the current page, including delayed events after navigation.

**Tradeoff:** less diagnostic detail and no performance telemetry. The existing
Sentry on/off and removal controls still work. Historic vendor data is not
deleted by a source change; review retention and remove previously captured
private data in vendor dashboards if applicable.

### SEC-04 — Medium: upload identity race and original-photo fallback

**Location:** `lib/seneca/services/storageService.ts:10`.

The upload used the current UID after asynchronous compression, permitting an
account change to redirect an earlier user's photo into a later user's path.
Compression errors uploaded the original photo, potentially retaining location
metadata and a personal filename.

**Fix:** capture UID, recheck after each asynchronous stage, restrict folders and
input types/sizes, reject failed conversion, require a JPEG signature on the
converted image, use opaque UUID filenames, and request private/no-store caching.
The editor now supplies a folder rather than a filename-derived nested path.

**Proof:** mocked compression failure and account switch both produce zero
upload calls; success writes to the original owner's opaque path. This tests
application logic, not Firebase rule enforcement or the image decoder itself.
An account change after an upload starts can still leave an orphaned object in
the original owner's folder; it is never returned to the new session.

### SEC-05 — Medium: body limits applied after allocation

**Locations:** `functions/ingest/[[path]].js`, `functions/api/polls/[id].ts`,
`cms/server/http.ts:39`.

The public handlers read entire request bodies before applying size checks.
Polls also accessed fields of parsed `null` without an object check.

**Fix:** streamed limits (2 MiB analytics; 1 KiB polls), object-only JSON,
consistent malformed-body errors, and GET/HEAD-only analytics asset retrieval.
Tests cover false Content-Length, oversized bodies, null and arrays.

### SEC-06 — Low: production static identity stub

**Location:** `app/api/admin/me/route.ts:5`.

The Next development stub returned a fabricated identity and enabled capability
flags in production static exports. Cloudflare middleware still protected real
API mutations; this was not a demonstrated publishing-authentication bypass.

**Fix:** only development returns the mock identity; other environments return
401. Regression verifies no production email is returned.

### SEC-07 — Low: response and error hardening

**Locations:** `public/_headers`, `cms/server/analytics.ts:82`.

Admin headers now detach the general X-Frame-Options value before setting DENY,
avoiding a combined ambiguous value. Analytics errors no longer echo arbitrary
upstream error bodies to the client. Existing admin JWT/origin checks and
generic unexpected-error responses remain in place.

## Open risks and release requirements

### SEC-08 — High-priority verification gap: Firebase authorization

**Evidence:** `lib/seneca/services/dataLogger.ts:156` writes beneath
`users/{uid}`; `lib/seneca/services/authService.ts` performs a browser email
allowlist check. No `firestore.rules`, `storage.rules`, or `firebase.json` is
present. A browser allowlist is not a server authorization boundary.

Before migration, export the actual deployed rules into version control and
test with the emulator: anonymous denial; user A cannot read/list/write/delete
user B data; allowed-owner access succeeds; collection-group queries cannot
bypass ownership; create/update/delete enforce the same invariants; field types
and sizes are bounded; storage paths, sizes and content types are constrained.
If access is limited to one email, enforce verified email or an authorized UID
on the server. Verify App Check enforcement separately; client initialization
does not prove enforcement. Do not replace live rules with guessed schemas.

### SEC-09 — High-priority dependency work remains

Initial root audit: **14 high, 3 moderate, 0 critical** affected packages.
After compatible `npm audit fix --ignore-scripts`: **12 high, 3 moderate,
0 critical**. Initial worker audit: **4 high**; after compatible updates: **0**.
These are affected-package counts, not independent exploitable vulnerabilities.
No forced downgrade or framework-major migration was applied.

| Remaining chain | Reachability assessment | Required follow-up |
|---|---|---|
| Firebase → `@grpc/grpc-js` | Advisories involve Node gRPC server certificate/error handling. Seneca uses browser Firebase; this audit found no app gRPC server. Installed dependency remains flagged. | Obtain a supported patched Firebase/gRPC dependency resolution; do not downgrade to Firebase 9 simply to clear audit |
| Tailwind / ESLint → braces, micromatch, fast-glob, chokidar | Pattern recursion / build-tool denial of service; chiefly relevant to untrusted build inputs and CI, not normal static page traffic | Supported upstream upgrades, isolated PR builds and restricted CI credentials |
| Next / Tailwind → PostCSS and selector parser | CSS/source-map file disclosure and parsing DoS; static export removes a production Next server but build-time input still matters | Resolve supported patched transitive versions; validate build/rendering before enforcing overrides |

Sharp and source-map-js findings cleared by the compatible root update. Worker
Wrangler/Miniflare/Undici findings cleared. Updated worker tooling requires
**Node 22+**; CI now uses Node 22. The local shell still uses Node 20. The updated
Wrangler CLI was checked successfully with the bundled Node 24 runtime
(`wrangler --version` → 4.151.0); use a supported runtime for worker commands.

### SEC-10 — Medium: persistent private data on shared browsers

**Locations:** `lib/seneca/services/firebase.ts:84`,
`lib/seneca/utils/privateCache.ts:1`.

Firestore IndexedDB persistence and owner-specific localStorage archives retain
private records after sign-out. Owner switching prevents accidental application
display across accounts, but these archives are not encrypted and sign-out is
not secure erasure. Same-origin malicious scripts or someone with access to the
browser profile can read them. Existing unsynced data was not deleted during
this audit. Add an explicit trusted-device policy and tested “remove local data”
flow that warns about pending writes before purging all relevant stores.

### SEC-11 — Medium: bearer image links

**Location:** `lib/seneca/services/storageService.ts:49` (`getDownloadURL`).

Receipt/journal image URLs are bearer links. Anyone obtaining a valid link may
retrieve the object; private cache headers do not turn the URL into an
authenticated read. New metadata handling does not revoke old links. For
strictly private receipts, migrate stored references to object paths and use
authenticated downloads or a verified server proxy. Verify storage CORS/rules
and plan token revocation for existing objects before rollout.

### SEC-12 — Medium: incomplete enforced script policy

**Location:** `public/_headers` admin CSP blocks objects, framing, base changes,
inline event attributes and off-origin forms, but its script/connect policy is
report-only. This does not independently prevent injected scripts from sending
data elsewhere. Test all editor/Firebase/worker/font flows and deploy an enforced
least-privilege policy with generated hashes/nonces where needed. Do not treat
the current report-only policy as an enforced XSS/exfiltration control.

### SEC-13 — Low/operational: public-service abuse limits

**Locations:** `worker/src/index.ts`, `functions/api/polls/[id].ts`,
`functions/api/admin/alt-text.ts`.

Cursor rooms have origin checks, bounded messages, socket caps and message
rate limits. Public callers can still mint many rooms; Origin is not identity.
Poll KV rate counters are eventually consistent and non-atomic. AI limits are
per isolate. Verify edge-wide quotas/rate controls and cost alerts. These are
abuse-resistance limitations, not demonstrated cross-user data leaks.

## Secret review and deployment checks

The redacted working-tree scan found no live GitHub token, PostHog personal
key, AWS access-key ID, Stripe secret or private-key block matching the scanned
patterns in tracked/nonignored source. Its only Google-key-shaped source match
was the explicit Firebase test fallback. `.env.production` contains public
configuration keys only. Firebase public configuration and Sentry DSNs are not
server secrets.

Ignored `.env.local` still names legacy browser-prefixed Gemini variables; the
current `getEnv("GEMINI_API_KEY")` path returns an empty string. If a real paid
API key was ever shipped in an older bundle, rotate/restrict it and remove old
artifacts. This scan is heuristic and did not certify all Git history, ignored
files, production bundles, vendor retention or hosting secret stores.

Before deployment, also verify Access policies cover admin/API routes on
custom domains **and preview origins**, R2 draft objects are not exposed by
public bucket bindings, source maps contain no secrets and are not publicly
served, and hosting permissions are least-privilege. CMS media uploads are
intentionally public; do not use that endpoint for receipts or private drafts'
confidential attachments.

## Validation

- 24 targeted security/session/Sentry tests passed, including eight new
  boundary tests. External fetches, storage SDK calls and JWT verification are
  mocked; these are reproducible local regressions, not a production pentest.
- Cloudflare Functions and cursor-worker TypeScript checks passed.
- Changed-file ESLint passed. Broad suite: **259/260 passed**; the existing
  Instagram test expects `/reel/.../embed/`, whereas `instagramFrame` emits
  `/p/.../embed/`. Neither `cms/embeds.ts` nor `tests/social-embeds.test.mjs` was
  changed by this audit. This non-security failure is not counted as a pass.
- On the local Node 20 shell, `npm test` cannot expand its literal file glob;
  the broad suite was run with explicit test paths. CI uses Node 22.
- Full application type check: pending completion at report drafting time.
- CI now runs the boundary/session/Sentry tests plus the API type check, with
  `contents: read` workflow permissions.
- No production accounts, databases or vendor logs were accessed or modified.

## Documentation used

- [Cloudflare Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
- [Sentry event filtering](https://docs.sentry.io/platforms/javascript/configuration/filtering/)
- [Sentry JavaScript migration reference](https://github.com/getsentry/sentry-javascript/blob/develop/MIGRATION.md)
- npm advisory details are retained locally in `.audit/security-root-final.json`
  and `.audit/security-worker-2026-10-15.json`; initial and post-update logs are
  kept separately. `.audit` is ignored to avoid committing local diagnostics.
