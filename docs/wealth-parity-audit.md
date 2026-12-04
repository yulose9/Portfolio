# Wealth parity and release audit

Follow-up implementation: [feature validation](wealth-feature-validation.md) records the reporting, budget, cache-isolation and integrity work completed after this audit. Findings below describe the audit snapshot; remaining release limitations are tracked in the follow-up.

14 October 2026. **Not ready to certify as shipped, secure, or full Money Lover parity.** Bills and AI remain excluded by user instruction. This audit distinguishes source implementation from authenticated backend verification and deployment.

## Research evidence

Official documentation revisited for [transactions](https://moneylover.zendesk.com/hc/en-us/articles/35483252404889-Create-edit-and-delete-transactions), [reports](https://moneylover.zendesk.com/hc/en-us/articles/34533897137177-Report-Definition-and-Usage), [budgets](https://moneylover.zendesk.com/hc/en-us/articles/34300604750617-Budget-Definition-and-Usage), [shared wallets](https://moneylover.zendesk.com/hc/en-us/articles/35187764576793-Share-a-wallet-with-another-user), [recurring transactions](https://moneylover.zendesk.com/hc/en-us/articles/36097569751833-Recurring-transactions-Definition-and-Usage), and [bank linking](https://moneylover.zendesk.com/hc/en-us/articles/39118321383577-Link-bank-accounts-with-MoneyLover). The [official website](https://moneylover.me/), support catalog and store listings were searched again. Earlier illustrated sources are in `money-lover-screenshots.html`.

These are public product specifications, not access to Money Lover's private backend, database schema, or every paid/native screen. Some guides are older than the application. No claim of exhaustive platform or region coverage is justified.

## Feature matrix

All implemented rows below remain **undeployed by this task**. Local persistence tests do not prove cloud authorization.

| Area | Source implementation | Remaining parity / verification |
|---|---|---|
| Income and expenses | Creation, editing, duplication, deletion, date, note, category, person and exclusion | Suggestions, complete metadata workflow and authenticated lifecycle tests |
| Wallets | Create, rename, archive, restore, exclude from totals, balance adjustment | Wallet-native currencies, credit limits/cycles and authorization tests |
| Transfers | Paired balance changes with fees; reversal/edit reducer | Concurrent clients, retries and actual server persistence tests |
| Debt and loans | Borrow/lend/collect/repay records | Dedicated counterparty balances and complete debt lifecycle UX; legacy unpaired repayments remain historical |
| Reports | Date/account/event filters, comparisons, expense bars and CSV | Opening/closing balances, income-category charts, interval trends, excluded-record totals, scoped drilldown |
| Budgets | Custom dates, multiple categories, account scope, rollover, in-app warnings and projection | Parent/child aggregate semantics, all/other categories behavior, push delivery and richer budget detail |
| Savings | Target linked to wallet balance and transfers | Separate contributions; multiple goals can currently count the same wallet balance |
| Recurring | Stored schedules, pause/end dates, review and post with occurrence IDs | Automatic background execution and delivery monitoring; current flow is manual |
| Categories/events | Custom hierarchy, rename/merge, event tags | Built-in collision handling and full travel workflow review |
| Currency | Original amount and manually entered historical conversion rate | Automatic FX and balances in each wallet's own currency |
| Receipts | Authenticated upload control and attachment URL | Actual upload, server/rules validation, retention and orphan cleanup |
| Export | CSV including IDs, destination and fees | Direct Google Sheets integration; full portable backup/import |
| Shared wallets | Missing | Invitations, acceptance, membership authorization, role enforcement and revocation |
| Bank linking | Missing | Supported provider, Philippine coverage, consent, secrets, webhooks and reconciliation |
| Native features | Missing | Target platform, biometrics/widgets/payment shortcuts |
| Visual parity | Seneca components and reference gallery | No completed screen-by-screen Money Lover comparison; a workbench is not equivalent to the app's complete navigation/UX |
| Bills / AI | Excluded | Do not implement as part of parity work |

## Data path and security findings

Money tools call `mutateWealth`, which applies a shared reducer. Signed-in writes use a Firestore transaction on `users/{uid}/global_data/wealth`; local sessions replace cached fields through a recovery record. Plans and budgets are maps in that same document. This is a browser-to-Firestore architecture, **not an independently validating financial backend**.

Firebase documentation fetched through Context7 confirms [transactions](https://firebase.google.com/docs/firestore/manage-data/transactions) retry on conflicts and fail offline. Atomicity does not establish authorization or validate every financial invariant against a hostile client.

Release blockers confirmed by source inspection:

1. No checked-in Firestore/Storage rules or emulator configuration was found. Live deployed rules were not available for verification. Client validation can be bypassed; it is not proof that invalid or cross-user writes are denied.
2. `dataLogger` logout cleanup removes only selected caches. Wealth caches remain, and a direct user-to-user auth transition returns without resetting the document registry. Private-cache ownership and controller reset need a comprehensive fix and account-switch tests.
3. Legacy queued field saves and new ledger transactions coexist. No authenticated multi-client test establishes that stale queued writes cannot overwrite newer financial state.
4. All records remain in one document. High-volume migration needs document-size testing and a per-record migration strategy.
5. The current browser suite deliberately uses local sessions and mocked admin responses. It does not test Firestore denials, Storage denials, real uploads, revocation, offline cloud writes or cross-device conflicts.
6. Fresh `npm audit --json` reports 14 high and 3 moderate advisories, zero critical. This is package-level reporting, not 17 independently proven exploitable vulnerabilities. Firebase/gRPC, Next/sharp and build/lint chains require individual reachability and fix assessment. No forced dependency upgrades were applied.

No production financial data or deployed rules were modified. The older `seneca-migration-audit.md` remains applicable.

## Defects repaired in this audit

- Destination-account reports now retain incoming transfer/lending/collection rows without counting their principal as income or charging the source fee twice.
- Transfer, lending and collection fees count as expenses, appear under Fees, and are included by the home money story and monthly Wealth summaries.
- CSV preserves record ID, destination account and fee in addition to existing columns; formula escaping remains.
- Recurrence rejects impossible calendar dates rather than silently normalizing them.
- Deletion rejects non-finite final account balances.
- The older debt-payment form now requires a paying cash account and posts both sides through the ledger reducer. Existing historical unpaired payments are not silently rewritten.
- Balance adjustment computes its delta from the current state inside the transaction callback, with a stable ID/date outside the retry callback.

## Verification scope

New regression tests cover incoming transfer visibility, source-only fee attribution, lending/collection expense reconciliation, CSV metadata and invalid recurrence dates. The monetary suite passed 22 tests. Current browser, lint and TypeScript results are recorded under `.audit/wealth-review-*`; final outcomes are appended after completion.

Remaining work is substantial. Neither the research nor the passing local tests justify calling the whole requested feature set shipped. Resolve isolation/rules/concurrency first, then close reporting/planning gaps and verify the UI against actual reference screens before release.

Final browser evidence: four Wealth checks passed in the combined run. Both Journal cases initially failed with a blank-page snapshot during startup and passed on an isolated warm-server rerun (2/2). Two new debt-payment checks passed on desktop/mobile, including the missing-source error and both balance updates. Thus eight distinct browser checks passed across those runs; the initial failures are retained in the audit logs rather than described as a clean first run. Targeted ESLint passed. The mobile workbench screenshot was inspected: no horizontal page overflow, but the fixed navigation overlays the footer at that captured scroll position; visual parity and every viewport state are not certified.

Full TypeScript checking did not finish during this audit and was stopped without diagnostics. It is **not** counted as passing; the previous pass is not evidence for these new changes.
