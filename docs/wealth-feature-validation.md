# Wealth implementation and feature validation

14 October 2026. Continues the [parity audit](wealth-parity-audit.md). No deployment or production database mutation was performed. Bills and AI remain excluded.

## Implemented and exercised

- Report period shortcuts: today, Monday-based week, month, quarter and year.
- Opening/closing cash balances reconstructed from current wallet balances and recorded movements. Transfers, fees, excluded adjustments, borrowing and debt repayments affect these balances correctly. Event filtering hides the wallet-balance panel rather than implying an event owns a balance. Missing historical activity cannot be reconstructed.
- Income-category breakdown and a daily income/spending chart. Chart buttons work on touch and keyboard; selecting a category/day retains the period, account and event scope when opening records. “Show all records” clears the drilldown.
- Excluded-record review. Such entries remain outside profit/spending totals but participate in account-balance reconstruction.
- All-category and Fees budgets, fee-aware budget totals, available daily allowance, and rollover-aware warnings. Choosing a new primary category resets its previous category selection.
- Borrowing now selects a liability and destination cash account correctly. Balance-adjustment records have a supported editing mode. Numeric account ID zero is no longer treated as an empty selection.
- Savings-goal creation rejects a second goal against the same account, avoiding double-counted progress for newly saved goals. Existing duplicate goals need a separate account assigned; their stored data is not rewritten automatically.
- Built-in category name collisions are rejected. Conflicting duplicate transaction IDs and stale edits fail with an actionable message. New debt repayments require a cash source at the reducer boundary as well as in the form.

## Data isolation changes

The working local cache now has an owner. Switching accounts archives the previous owner's private data separately, restores only the next owner's saved cache, disposes synced-field controllers and detaches document subscriptions. Seneca providers remount on identity changes. Unknown pre-upgrade data seen on a signed-in startup is preserved in an unassigned archive, not imported into that account or shown in signed-out local mode. Existing explicitly local sessions remain usable.

Interrupted cache restores retain their original archive for retry. Storage failure blocks the app's auth gate rather than assigning partially swapped data to a new user. A generation check prevents an in-flight money mutation from updating the next identity's local cache.

Financial fields no longer use dirty-cache merge replay or generic queued writes: they must use the atomic ledger path. Authoritative missing Wealth data clears stale cached fields. These are application protections, not a replacement for Firestore/Storage security rules. Browser caches remain local plaintext; this is logical account isolation, not encryption or protection against someone controlling the browser profile.

## Verification

- 35 monetary/report/cache unit tests, including cent arithmetic, source-only transfer fees, stale edits, recurrence boundaries, opening/closing reconstruction, account switches and interrupted cache restoration.
- 14 distinct desktop/mobile browser scenarios passed across the final regression run and adjustment follow-up: Journal navigation, expense/budget persistence, account/transfer editing, recurrence, category propagation, CSV download, repayment source validation, scoped reports, borrowing, local-mode cache isolation, all-category budgets and adjustment editing.
- Targeted ESLint and the final full TypeScript check passed. Logs are under `.audit/wealth-features-lint.txt` and `.audit/wealth-features-types-final.txt`.
- Desktop/mobile screenshots inspected. Chart rows are focusable buttons, the timeline preserves totals on narrow screens, and browser checks report no horizontal page overflow. Full-element mobile captures include the fixed navigation at its actual viewport position.

| Before | After | Why |
| --- | --- | --- |
| Report bars opened unfiltered records | Exact period/account/event/category drilldown | Details must explain the selected total |
| Only expense bars and three totals | Income breakdown, daily movement and balance endpoints | Shows both earning and spending with useful context |
| Budgets skipped transfer fees | Fees and all-category scopes | Prevents understated spending |
| Shared unowned cache and retained controllers | Owner-specific working cache and remounted state | Prevents previous-account data appearing in the next session |

## Still unfinished

Shared wallets, bank linking, direct Google Sheets export, automatic FX, native widgets/biometrics, background recurring execution, push delivery, full credit-card servicing, complete Money Lover report/budget semantics, and high-volume per-record database migration are not implemented. Provider configuration/platform selection is required for several integrations. No placeholder controls claim these capabilities.

Live Firebase authorization, authenticated two-device conflicts, actual receipt storage and cross-tab identity races still require dedicated integration tests. The existing dependency advisories remain unresolved. Historical unlinked transactions may not support reversal or accurate balance reconstruction. Do not treat this pass as full Money Lover parity or production security certification.
