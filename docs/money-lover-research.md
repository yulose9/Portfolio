# Money Lover → Seneca Wealth

Historical research snapshot. For current implementation gaps, security findings and validation, see [the 14 October parity audit](wealth-parity-audit.md). The status cells below describe the initial pass, not the current release. Bills and AI were subsequently excluded by the user.

Research date: 13 October 2026. This is a verified public-documentation inventory, not a claim of complete parity or a hands-on test of paid features. Platform, region and subscription differences matter.

## Feature map and implementation status

| Area | Documented Money Lover behavior | Seneca status / next work |
|---|---|---|
| Transactions | Amount, category, wallet, date, note; editing, deletion, suggestions, optional location/person/photo/event and report exclusion. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/35483252404889-Create-edit-and-delete-transactions) | This pass adds categorized expenses and date selection to the existing account transaction flow. Receipt attachments, suggestions and report exclusion remain. |
| Budgets | Category limits; weekly/monthly/quarterly/custom periods; multiple categories; projected spending; warnings at 75%; remaining and overspent totals. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/34300604750617-Budget-Definition-and-Usage) | This pass adds monthly single-category budget creation/edit/deletion and actual expense progress. Custom periods, rollover, projections and notifications remain. |
| Reports | Wallet/time filters, income/expense/net-income charts, category breakdowns and trends. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/34533897137177-Report-Definition-and-Usage) | Existing balance, cashflow and Money Story summaries are partial. Add category drilldowns, comparison periods and explicit report-exclusion semantics. |
| Savings | Financial goals and savings progress. [Official product](https://moneylover.me/) | Assets exist; dedicated money goals and funded contributions still needed. |
| Debt and loans | Borrowing, lending, repayment and collection tracking. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/36403994024345-Debt-Loan-definition-and-usage) | Liabilities/payment tracking is partial. Add counterparty records and linked cash-account repayments before claiming loan parity. |
| Recurring entries | Scheduled daily/weekly/monthly/yearly transactions. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/36097569751833-Recurring-transactions-Definition-and-Usage) | Missing. Requires occurrence IDs, timezone handling, retries and duplicate prevention. The September 2024 guide describes device-local limitations; verify current behavior before copying those constraints. |
| Bills | Due-date reminders and repeating bills. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/36058137621145-Bills-Definition-and-usage) | Missing. A reminder is separate from a recorded payment; never silently deduct money when a bill becomes due. |
| Events / travel | Event-based spending and travel tools. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/35969009741337-How-to-use-Events-and-Travel-Mode) | Missing. Add event tags, original currency and a stored conversion rate; never retroactively revalue old expenses. |
| Shared wallets | Invitation and membership flow with owner/member distinctions. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/35187764576793-Share-a-wallet-with-another-user) | Missing. Requires membership-authorized Firestore rules, not only UI filters. |
| Bank linking | Separate linked-wallet service/subscription. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/39118321383577-Link-bank-accounts-with-MoneyLover) | Missing. Philippine bank coverage unverified. Requires a vetted provider and explicit consent; no bank-password fields or unofficial API token collection. |
| Paid analytics | Money Insider is a separately documented product. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/35757921060121-Money-Insider-Definition-usage-and-purchase-instructions) | Missing; do not equate ordinary cashflow charts with this service. |
| Premium features | More wallets/budgets, recurring records, events, debt tools and exports; linked services have separate terms. [Guide](https://moneylover.zendesk.com/hc/en-us/articles/35836986998809-Premium-Main-features-and-purchase-instructions) | CSV/Sheets export, richer wallet types, transfers and custom category management remain future work. |
| Platform features | Store listings describe multi-device use and device security; native capabilities differ by platform. [Google Play](https://play.google.com/store/apps/details?hl=en-US&id=com.bookmark.money), [App Store](https://apps.apple.com/us/app/money-lover-money-manager/id486312413) | Web sync already exists, but PIN/biometrics, native widgets and payment automation are not implemented equivalents. |
| AI / payment shortcuts | Support catalog contains receipt scanning, AI entry, Siri, Google Pay and Apple Pay guides. [Support catalog](https://moneylover.zendesk.com/hc/en-us) | Future integrations. Validate extracted amount/date/category and require confirmation before committing financial records. |

## Screenshot references

See `money-lover-screenshots.html`: eight images from the current public Google Play gallery, plus links to official illustrated walkthroughs. These are references, not Seneca screenshots. The collection does not claim every historic, paid, regional or iOS screen. Images stay at their official URLs; no proprietary assets are copied into Seneca.

## GitHub findings

Search surfaced unofficial clients, not a verified official application source repository. Examples: [syahidfrd/moneylover-cli](https://github.com/syahidfrd/moneylover-cli), [leMaik/moneylover-cli](https://github.com/leMaik/moneylover-cli), [moneylover-import](https://github.com/alamkanak/moneylover-import). Do not install reverse-engineered connectors or reuse their credential-handling patterns. They are not evidence of a supported integration API.

## This implementation

- Expenses use `withdrawal` plus additive `spendingCategory`; asset category retains its existing meaning.
- Dates use Philippine calendar days. Budget sums use integer cents and exclude deposits, debt payments, invalid dates and uncategorized legacy records.
- Budgets use `wealth.categoryBudgetsV1` via the existing synced-field layer; local cache is `wealth_category_budgets_v1`. Deletion uses tombstones.
- Legacy expenses are not assigned guessed categories. They do not count toward a named category budget until categorized.
- This first budget version targets the current month and all eligible accounts. It does not roll limits forward automatically.

## Safe implementation order

1. Current pass: expense entry, dates, amount controls, monthly category budgets.
2. Ledger integrity: atomic account/transaction changes; edit/delete reversals; idempotency; transfers that do not inflate income or spending.
3. Reporting: category breakdowns, custom periods, comparisons, CSV exports and reusable category management.
4. Planning: savings goals, bill reminders and recurring transaction scheduler with occurrence-level duplicate prevention.
5. Services: authorized shared wallets, receipt extraction, notifications and bank-provider integration.

Before production, resolve the existing migration audit: UID-scoped private caches, verified live security rules, cross-document consistency and concurrent writes. This pass tests local persistence; it does not establish live Firestore authorization or bank-grade ledger guarantees.

## Design review

| Before | After |
|---|---|
| Empty editor showed a floating insert control | Floating plus removed; formatting tools remain |
| Journal consistency required counting entries | A 52-week day grid and current streak expose progress; days open entries |
| Transaction action used a separate button style | Home's Seneca primary/outline buttons and animated amount display |
| No categorized expense creation or category budget | Dated expense records and editable monthly category limits |

## Verification

- Seven journal and money-calculation unit tests passed.
- Both desktop and mobile cover entry-day navigation, no floating insert control, expense/account updates, budget create/edit/overspend/delete and persistence after reload.
- Final browser run: three passed; the last mobile worker exited before starting its test. The isolated mobile rerun passed (21.9 seconds).
- Targeted ESLint and full `tsc --noEmit` completed successfully.
- Desktop and mobile screenshots reviewed; page-width overflow assertion passed after the budget flow.
- No production deployment or live Firestore write validation performed.
