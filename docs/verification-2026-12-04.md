# Verification, 4 December 2026

What was finished from the Codex backlog and the October security review, how it was checked, and what is still open.

## Closed

### Seneca owner lock (SEC-08)
- Firestore and Storage rules now admit one Firebase uid, not "any signed-in account". Deployed to `seneca-web` on 4 Dec.
- The browser checks the same uid (`NEXT_PUBLIC_SENECA_OWNER_UID`) before it opens Seneca, so another Google account sees a clear message instead of empty screens.
- Emulator test: a verified account other than the owner reads and writes nothing (`firebase/integration.test.mjs`).

### Private photos (SEC-10)
- New uploads no longer store a Firebase download URL. A download URL carries a bearer token: anyone who has the link can open the photo, for ever.
- Entries now store a token-free reference. The app fetches the bytes with the owner's session (`getBlob`) and shows them as a blob URL.
- Bucket CORS (`firebase/storage.cors.json`) allows GET from nazarene.dev, the pages.dev host and localhost:3000 only.
- The bucket had 0 objects on 4 Dec, so no old tokens needed revoking.

### Signing out of a shared device (SEC-11)
- Home > "Sign out of this device" saves pending changes, signs out, deletes the Firestore offline cache and the local private cache, and reloads.
- It warns first when some changes have not synced.

### Two devices editing the same thing
- Before: the last device to save won the whole field, so a journal entry written on the phone could vanish when the laptop saved.
- Now: each device keeps the value its edit started from. On save it merges three ways: maps key by key, lists of items with ids item by item. When the field is contested it saves inside a transaction.
- Unit tests: `tests/seneca-merge.test.mjs`. Emulator test: two devices adding journal entries at once keep both.

### Document conversion
- Copies a page with its subpages (up to 100), skips trashed children, remaps links inside the copy, and gives polls new ids.
- A copy that links to private pages outside it is refused and names the pages.
- Collections are reported, not copied. Folders are matched by name.
- 20 conversion tests pass.

### Poll abuse
- Cloudflare rate limit on the zone: POST to `/api/polls/` is limited to 10 per 10 s per IP and data centre, then blocked for 10 s.

### Admin CSP (SEC-09, reduced)
- The report-only policy now lists every host Seneca and the admin really use (Firebase, Open-Meteo, Nominatim, jsDelivr, the cursors worker, Instagram embeds), so its reports show real problems only.

## Still open

| Item | Why it is open | What closes it |
| --- | --- | --- |
| SEC-12: CSP is report-only | Enforcing it risks breaking admin until reports are clean for a while | Read the reports for two weeks, then switch the header to `Content-Security-Policy` |
| Firebase App Check | Client code exists behind `RECAPTCHA_ENTERPRISE_SITE_KEY`. With the uid lock its gain is small, and enforcing it wrongly locks the owner out | Create the reCAPTCHA key, set the env var, monitor, then enforce |
| Rate limit on `*.pages.dev` | Zone rules do not apply to the pages.dev host | Polls on pages.dev still pass through the Function's own checks; add a Function-level limit if abuse shows there |
| Link previews in apps | Facebook, Telegram, WhatsApp and Slack keep their own preview caches | Image names are content-hashed, so new posts are fine. Re-scrape old links with each app's debugger if needed |
| Wealth (Money Lover parity) | Wealth is turned off by choice | Research is in `docs/money-lover-research.md` and `docs/wealth-parity-audit.md` |

## Test state on 4 Dec

- Unit tests: 340 of 340 pass (`node --loader ./tests/typescript-loader.mjs --test tests/*.test.mjs`).
- Firebase emulator tests: 15 of 15 pass (`npm run test:firebase`, needs Java 21).
- Type check: clean for the app and for `functions`.
- Browser tests against the production build: many failures are expected, not bugs:
  - Seneca specs need the dev-only local session, so they fail against a production build.
  - Wealth specs fail because Wealth is off.
  - Several specs check old copy (for example a shortcut label, or a single `status` region where the page now has four).
- Product demos: the player asked for `/demos/<scene>/`, which the static host answers with a redirect and the test server with 404. It now asks for `/demos/<scene>`.
- Product demo editor: the caption and appearance fields stayed hidden, because the editor turns editable after it loads and the demo block never re-rendered. The block now follows the editable state. All 3 demo browser tests pass.
