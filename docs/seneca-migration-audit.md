# Seneca migration review

Date: 2026-10-12. **Deployment decision: blocked pending backend verification.**

This review covers the Seneca browser app, Firebase client configuration, authentication, Firestore synchronization, Storage uploads, journal HTML/AI boundaries, telemetry, and the npm dependency graph. It is a source review and local test pass, not a penetration test or proof of the deployed project's configuration. No database writes, rule deployment, hosting deployment, or credential rotation were performed.

## What runs where

- The UI is a Next.js static export served by the existing Cloudflare deployment. `/api/admin/*` production operations are Cloudflare Pages Functions protected by `functions/api/admin/_middleware.ts`, which verifies Cloudflare Access JWTs and same-origin write requests. The Next.js `/api/admin/me` file is a development/static stub, not a production authentication boundary.
- Seneca calls Firebase Auth, Firestore and Storage directly from the browser. Cloudflare Access does **not** protect those independent Firebase endpoints. Firestore and Storage rules must enforce authorization themselves.
- Firestore records live under `users/{uid}/global_data/{document}`, `users/{uid}/daily_logs/{date}`, and `users/{uid}/preferences/settings`. Local mode is device-only. It does not prove cloud persistence.
- Deploying the website and deploying Firebase rules are separate actions. Moving this static export to Firebase Hosting without the Cloudflare Functions would break its admin backend. There is no checked-in Firebase deployment configuration here.

## Findings

| Severity | Boundary | Evidence and status | Required follow-up |
| --- | --- | --- | --- |
| High | Database authorization | No Firestore/Storage rules, emulator configuration, or rule tests were found in the repository. Live rules were not accessible through the available tools. `authService.ts` checks an email in the client only; a modified client can bypass it. | Export existing deployed rules before changing them. Require authenticated ownership plus the intended server-controlled membership/verified identity. Test unauthenticated, unrelated user, unapproved user, owner, create/update/delete, malformed fields, oversized documents and forbidden paths in the emulator. Never replace existing rules blindly. |
| High, mitigated in source | Paid API credential exposure | `firebase.ts` previously read Gemini secrets through `NEXT_PUBLIC_*`, used by journal and weather services. Those reads have been removed. No secret values were printed. | Rotate any previously published Gemini key and remove public-key environment variables from hosting. Journal rewrite is unavailable until a protected server gateway is implemented. Regular journal editing/saving and deterministic weather remain usable. |
| High, mitigated in source | Private-content telemetry | Sentry Replay previously used unmasked text/media at 100% sampling and forwarded browser console output. Replay sampling is now zero, text/media masking enabled, and browser console forwarding removed. | Rebuild/redeploy to affect clients. Historical telemetry and already-loaded clients are not erased by this change. Review retention and access in Sentry. The existing kill switch still applies. |
| High | Account isolation on shared devices | LocalStorage keys and the synced-field registry are not UID-scoped. Logout clears only some cached fields; direct account switching does not reset every controller. Firestore itself uses UID paths and checks the UID before flushing, but that does not isolate browser caches. | Namespace private caches by UID; clear/reset all controllers and drafts on identity changes. Test A→logout→B and direct A→B, including offline pending edits. Do not use the current local-mode cache as a secure multi-user session. |
| High / moderate | Dependencies | `npm audit --json` reports 14 high, 3 moderate, 0 critical affected dependency entries, including propagated findings. This is not 17 distinct exploitable bugs. Raw report: `.audit/seneca-dependency-audit.json`. | See reachability notes below. Resolve or explicitly accept each reachable finding before release; do not blindly apply npm's proposed major upgrades/downgrades. |
| Medium | Sync integrity | Whole arrays/maps are stored in single document fields; dirty merges can resurrect removed entries and concurrent edits can overwrite each other. A study portfolio is also one atomic field. Firestore's document size limit eventually affects journal/history growth. | Two-device offline/reconnect tests, tombstones or per-record documents for deletion, concurrency strategy and bounded/paginated history before treating this as a multi-device migration guarantee. |
| Medium | Upload trust | `storageService.ts` compresses images on the client and can upload the original on compression failure. Client compression is not a security control. Storage download tokens can act as bearer links. | Verify deployed Storage rules restrict owner, path, allowed types and size on both create/update. Re-encode/inspect uploads server-side if the assets must be private or untrusted uploads are enabled. |
| Medium | Error/status accuracy | Writes are debounced; UI success currently means a local edit was accepted, not that Firestore acknowledged it. Snapshot errors are logged; the status can fall back to offline without exposing an actionable permission error. | Test rule denials and offline write retries. Distinguish pending, server-confirmed and denied writes before claiming “saved to cloud.” |
| Medium | Content Security Policy | Production `_headers` has a limited enforced policy and a broader report-only policy. The latter does not list all Firebase/App Check connections. | Exercise Auth, Firestore, Storage and embeds against deployed response headers; build an explicit allowlist before enforcing the report-only policy. |

### Dependency reachability

- `@grpc/grpc-js` is a Firebase Node transport dependency; the browser app uses web transports. Its server certificate/error-message findings do not imply the browser SDK is exploitable. Verify server/build usage before classifying it unreachable.
- `braces`, `micromatch`, `chokidar`, `fast-glob`, Tailwind and Next ESLint affect build/lint processing. Trusted local source narrows exposure, but they still execute in CI.
- PostCSS and `source-map-js` findings affect CSS/source-map processing; inspect user-supplied CSS and CI inputs. Some fixes suggested by npm change major framework versions.
- `sharp`/librsvg affects image processing. Determine whether this deployment invokes it on untrusted SVG; a static export is not an image-optimizer server.
- Advisory URLs and exact vulnerable ranges are retained in the JSON audit artifact. Review again after dependency remediation, no later than 2026-10-19.

## Controls found in the source

- UID-qualified Firestore paths and a UID check before pending writes are flushed.
- Shared snapshot subscriptions, server hydration before queued writes and local dirty tracking.
- DOMPurify sanitization for legacy journal HTML, restricted YouTube iframe sources, and `noopener noreferrer` on new-window links.
- Cloudflare admin middleware verifies JWT signature, issuer, audience, expiry and allowed email; write requests require same-origin headers. This protects the admin API, not Firebase.
- PostHog disables recordings/autocapture and drops `/admin` events in `before_send`.
- Sentry's central `enabled` switch is tested across client, server, edge and hooks.

## Study data compatibility

New study edits use `global_data/studyGoal.portfolio` with version 1, a focused subject ID, an explicit multiple-study setting, and per-subject goals/histories. Existing `activeStudyGoal` and `studyHistory` are read as the fallback and left intact. The first intentional edit copies those values into the portfolio. Switching retains the earlier subject's history. Passing retains the history, removes that subject from active study and updates the certification status.

Certification completion and the study portfolio currently write to separate documents, so they are not a cross-document transaction. Reconcile/retry if one write is rejected. Older clients only understand the legacy fields; stop old clients during migration. Rolling back the UI does not restore newer portfolio edits to the legacy fields automatically.

## Release verification required

1. Export/backup the actual Firestore data and existing rules; the Home export only includes locally cached logs and is not a full database backup.
2. Use a staging Firebase project or local emulator, not production records, for validation. No Java/Firebase emulator executable was found on this machine during this review.
3. Verify cloud CRUD and reload on a second signed-in device for time blocks, journal, wealth, goals, life settings, preferences and study subjects. Exercise network loss, account changes and denied writes.
4. Verify ownership/rule abuse cases and Storage bounds. Confirm App Check enforcement in the console; initializing the SDK alone is not enforcement.
5. Resolve dependency findings, rotate any previously exposed secret, configure a server-side AI gateway if rewrite is needed, and fix browser cache isolation.
6. Run unit/browser tests and production build. Deploy the frontend and Firebase rules through their respective pipelines only after those checks pass.

## UI design decisions

Seneca's established Sunlit direction is retained: Figtree, ink text, quiet neutral surfaces and apricot for selected actions. Energy 2 / rhythm 2 / motion 2. Desktop editing uses a centered bounded workspace so long forms do not span the screen; phones retain a bottom sheet. Short opacity/position transitions explain opening and closing. Focus and selection stay visible without motion. Fluent icons use the existing picker and renderer. Growth lays out goals and certification groups according to available width.

| Before | After | Purpose |
| --- | --- | --- |
| Bottom-sheet motion on desktop | Shared Base UI responsive dialog | Desktop editing with managed focus, Escape and scroll locking |
| Large phone-style new-task icon/form | Inline Fluent icon, labeled fields and desktop columns | Reduce scanning distance and use available width |
| One shared study history | Per-subject history, opt-in parallel study, pass confirmation | Prevent streaks from mixing when changing subjects |
| Journal cue on button press | Cue after the entry is locally created | Align feedback with the logged state |
| Always-visible Protocol banner | Persistent show/hide control | Reach today's list directly |

Browser and test results are recorded in `.audit/seneca-migration-browser.txt`, `.audit/seneca-typecheck.txt`, and the Playwright `test-results` screenshots. Local UI checks are not a Firebase authorization sign-off.

## Local verification and delivery gate

Final verification: 2026-10-13.

- All 51 focused Seneca, Sentry and admin security-helper unit tests passed (`.audit/seneca-final-unit.txt`). This includes legacy study migration, separate subject histories, completion and prototype-key handling.
- Twelve selected desktop/mobile browser regression runs passed (`.audit/seneca-migration-regression.txt`). Both final new-task runs passed with actual submission, focus restoration and updated dark-mode field styling (`.audit/seneca-task-final.txt`). These exercise local persistence, not live Firebase writes.
- TypeScript passed both the initial standalone check and the final production build. Scoped ESLint reported zero errors and four existing warnings. A redundant standalone TypeScript rerun was stopped during the production build to reduce memory contention. The broader unit suite was interrupted after stalling in unrelated tests and is not counted as a pass.
- Dialog screenshots are preserved in `.audit/seneca-migration-screens/`. Desktop centering, mobile overflow, Fluent rendering, Escape and focus restoration are covered in browser checks. Audible sound output has not been independently measured.
- The first production build compiled but failed collecting `/cookies` while a development server used the same `.next` directory. Development now uses `.next-dev` to avoid that collision. The final production retry passed with exit code 0 and generated all 41 static pages (`.audit/seneca-production-build-retry.txt`). Existing lint and Sentry JSON-import warnings remain; no Sentry upload token was supplied to this verification build.

**Gate:** the requested local UI flows have test evidence. Production deployment is not approved by this review: the authorization, cache-isolation, dependency and cloud-persistence follow-ups above remain open. No deployment or production migration was performed.
