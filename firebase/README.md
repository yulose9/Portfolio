# Seneca's Firebase rules

`firestore.rules` and `storage.rules` are copies of the rules live on the
`seneca-web` project, pulled on 2026-10-19 (Firestore ruleset
`d535f295-6ac4-447f-b6bc-7fa90ed72ede`, Storage ruleset
`9ef3db95-307a-43f3-bb50-bf3711486727`). They're the record of what protects
the data: the Firebase web config in `.env.production` is public by design.

Both are owner-only, and since 2026-12-04 pinned to one account: only the
owner uid in `APP_OWNER_UID()`, with a verified email, can read or write
`users/{that uid}/…`. Any other Google account that signs in gets nothing, not
even a tree of its own. Before the pin, two other accounts had signed in once
(December 2025); neither had stored anything. The app reads the same uid from
`NEXT_PUBLIC_SENECA_OWNER_UID` only to show a clear "wrong account" message.

Deployed 2026-12-04 with `firebase deploy --only firestore:rules,storage
--project seneca-web` from this folder.

Photos are private too: uploads store a token-free URL, and the app loads the
bytes with the signed-in session (`lib/seneca/services/privateImages.ts`), so
the rules check every read. That needs the bucket CORS in `storage.cors.json`
(applied to `seneca-web.firebasestorage.app` on 2026-12-04).

These files aren't deployed from here. To change the rules, edit them in the
Firebase console (or deploy with the Firebase CLI), then copy the result back
here so the two stay the same.

## Repeatable verification

On 2026-11-12, both rule files were fetched again through Firebase MCP and
matched these copies. No production records were read or changed by the tests.

Install Node 22 and Java 21, then from the repository root:

```sh
npm ci
npm ci --prefix firebase --ignore-scripts
npm run test:firebase
```

Java can be a portable Temurin JRE: set `JAVA_HOME` and put its `bin` first on
`PATH`. The tests load the rules with the fixture uid `alice` in place of the
owner uid.

The isolated test tools have their own pinned lockfile. The suite starts only
Firestore and Storage on loopback, using `demo-seneca-verification`. It rejects
unexpected emulator addresses; a demo project cannot fall back to live services.
The CLI downloads emulator binaries on the first run. CI runs the same suite.

Tests cover verified-owner CRUD, anonymous/unverified/cross-owner denial,
collection queries, unknown paths, forged daily-log ownership, image types and
upload size limits. They also run the actual `dataLogger.ts` through the Firebase
SDK to check concurrent field edits, selected-day writes, undo after reload,
offline reconnection, queued-write isolation on account switching, a verified
stranger being denied, and two devices adding or editing journal entries at the
same moment without losing either change.

These are integration tests with synthetic auth claims and browser lifecycle
adapters. They do not prove real Google login, browser IndexedDB persistence or
mobile interactions. Simultaneous edits to lists of items with an `id`, and to
maps, are merged (`lib/seneca/utils/mergeThreeWay.ts`; online saves of those
fields run in a transaction). Two edits to the same plain value still keep the
last save. The rules restrict
owners and basic write shape; `data.size()` counts top-level fields, and the date
rule validates shape rather than real calendar dates. The client validates dates.
Storage checks declared content type and size, not image bytes; the app's upload
pipeline decodes/re-encodes images before upload.
