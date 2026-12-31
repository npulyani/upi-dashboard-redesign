# RBI payments and card data: repo plan

Written 31 Dec 2026. Covers getting both RBI datasets into the database and keeping them current. Charts and insights are a later phase. Replaces the data steps (1–3 and 6) of `rbiSubstitutionPlan.md`.

## Status

- [x] Fetch and check all of 2025 and 2026 (Dec 2026 is not published yet)
- [x] Save as CSV in `data/rbi/`
- [x] PR 1: tables and scripts written, dry run clean
- [x] PR 1: run the migration, load the database
- [x] Bank logos
- [x] PR 2: monthly automation
- [x] PR 3: query layer (nothing on the site uses it yet)
- [ ] Later: insights and charts

## The two datasets

| | National (PSI) | Bank-wise cards |
| --- | --- | --- |
| RBI page | `Scripts/PSIUserView.aspx?Id=N` | `Scripts/ATMView.aspx?atmid=N` |
| Dec 2024 → Nov 2026 IDs | 43 → 66 | 166 → 189 |
| One row per | series per month | bank per month |
| Contents | 83 series: UPI, IMPS, NEFT, RTGS, cards, wallets, cheques, ATM cash, infrastructure, international cards | 26 metrics: ATMs, POS terminals, QR codes, credit and debit cards outstanding, transactions and spend at POS, online, other, and cash |
| Saved file | `data/rbi/psi_monthly.csv` (1,992 rows) | `data/rbi/bank_card_stats.csv` (1,530 rows) |

Dec 2024 is included so January 2025 has a previous month to compare with.

**How they combine:** they join on year and month. PSI is the source for national totals and for comparing cards with UPI. The bank-wise data is the source for anything by bank. Card totals exist in both, so each load checks one against the other.

## Check results, all 24 months

- The same 83 PSI series appear in every month. The bank-wise headings were arranged differently in Aug 2026, with the same columns in the same order.
- RBI's UPI volume and value match `upi_p2p_p2m` exactly, to RBI's rounding.
- Bank rows add up to RBI's total row, within a few units.
- Bank totals match the national totals within 0.05% for credit POS, debit POS and debit ATM cash, once RBI's revisions are applied.

## Rules the scripts must follow

1. **Units.** PSI volumes are in lakh: divide by 10 for millions. Bank-wise values are ₹ thousand: divide by 10,000 for ₹ crore. Bank-wise volumes and card counts are actual numbers.
2. **Revisions.** Each PSI page restates the previous month and the year-ago month. Process oldest to newest and let the newest publication win. This changed 72 series-months by more than 0.1%. Bank-wise pages are revised in place, so re-read recent months.
3. **Month from the page title, never from the ID.** Titles can contain typos (RBI has "Decmber 2024"), so match on the first three letters.
4. **Ignore other tables on the page.** PSI pages also carry an unrelated footnote table and header rows that look like data. Accept only known labels with the expected number of cells.
5. **POS and online are separate.** PSI's "Others" for cards is online plus other; only the bank-wise data splits the two.

6. **Counts can be fractional.** RBI published 1,049,680.5 UPI QR codes for HDFC (Nov 2025) and 1,592,307.91 debit cards for RBL (Aug 2026). Store them as reported, so count columns are numeric.

### Bank identity

Store a stable `bank_key` so renames do not break a bank's history.

- North East Small Finance Bank (to Apr 2025) becomes Slice Small Finance Bank (from May 2025). The branch and ATM counts carry over, so treat them as one bank.
- Paytm Payments Bank ends in Mar 2026.
- Shinhan Bank starts in Oct 2026.

An unknown bank name should stop the load until it is mapped.

### Bank logos

`public/bank-logos/<bank_key>.png`, one per bank, saved from the addresses in `data/rbi/bank_logo_sources.csv` on 31 Dec 2026. When adding a bank to `rbiMaps.mjs`, add its logo too. Show initials if a file is missing, as `AppLogo` does. About a dozen are only 16 px, so keep logos small (26 px or less) unless replaced with better files.

### New cards

RBI publishes cards outstanding, not cards issued. Calculate **net cards added** as this month minus last month, and label it that way. Some moves are too large to be normal activity and need a flag, for example:

| Month | Bank | Debit cards |
| --- | --- | --- |
| Jan 2025 | Indian Overseas Bank | 2.05 crore → 1.78 crore |
| Apr 2026 | AU Small Finance Bank | 89 lakh → 1.12 crore |
| Nov 2026 | ESAF Small Finance Bank | 53 lakh → 31 lakh |

Flag any change over 10% and 1 lakh cards. There are 26 so far, many of them real growth at small banks such as Slice. Keep the reported value; do not correct it.

## PR 1: tables, scripts, load

| File | Purpose |
| --- | --- |
| `supabase/migrations/add_rbi_data.sql` | The three tables below, safe to re-run, public read on each |
| `scripts/rbi.mjs` | Shared: page fetch, table parser, month lookup, checks, upserts |
| `scripts/rbiMaps.mjs` | The accepted series, columns and banks |
| `scripts/fetch_rbi.mjs` | Updates both datasets for one month: `--year 2026 --month Nov [--dry-run]` |
| `scripts/fetch_rbi_all.mjs` | Loads the full range, Dec 2024 to latest, `[--dry-run]` |
| `data/rbi/*.csv` | Checked snapshot; the dry run compares against it |
| `docs/scripts-reference.md` | Document the new scripts |

**Tables**

- **`rbi_psi_monthly`**: `year, month, month_num, series_key, part, label, volume_mn, value_cr, count_lakh, source_id, updated_at`. Unique on `(year, month_num, series_key)`.
- **`rbi_banks`**: `bank_key` (primary key), `display_name, bank_group, rbi_names[]`.
- **`rbi_bank_card_stats`**: `bank_key, year, month, month_num`, the 26 metrics, `source_id, updated_at`. Unique on `(bank_key, year, month_num)`.

No new package is needed. Stop without writing on an unknown label or bank, a wrong month, or a wrong cell count. Warn on a mismatch with UPI totals (over 1%) or between the two datasets (over 0.5%).

**Order**

1. Write the migration and scripts.
2. Dry run; the result must match the CSVs.
3. Migration run by hand in the Supabase SQL editor.
4. Load, then confirm 24 months in both data tables and that a public (anonymous) read returns rows.

## PR 2: monthly automation

- `.github/workflows/ingest-rbi.yml` runs `scripts/run_rbi_update.mjs` at 09:45 IST on the 1st, 11th and 21st. It is separate from the NPCI job so that a late RBI release cannot fail it.
- Each run re-reads the last five months, compares them with the database, and writes only new or revised rows. This covers late releases, revisions and missed runs.
- It opens a GitHub issue when data is added or revised, or when the run fails. Otherwise it is silent.
- A month still missing after about three months counts as a failure, since RBI has probably moved its pages.
- RBI accepts requests from GitHub's servers: tested on 31 Dec 2026 with 12 requests from 3 runners.
- An unknown series or bank stops the run. Add it to `scripts/rbiMaps.mjs`, plus a logo for a new bank, and re-run.
- When the app starts showing this data, add the site rebuild step from `ingest-monthly.yml`.

## PR 3: query layer

- `src/lib/upi/rbi.ts`: types, the series list (`RBI_SERIES`), and pure calculations. `changeOver(series, month, metric, 1 | 12)` gives month-over-month or year-on-year change.
- `src/lib/upi/rbiQueryOptions.ts`: fetches, read in pages because both tables exceed Supabase's 1,000-row response limit.
- `src/lib/upi/hooks.ts`: `useRbiNational(keys)` and `useRbiBankCards()`. The second returns each bank's history, all banks combined, and the banks in a given month.
- `src/components/upi/BankLogo.tsx`: the saved logo, falling back to initials.

Rules for the screens that use it:

- On error the hooks return empty data (`latest` is null), so hide the section.
- `credit_cards_added` and `debit_cards_added` are net: cards issued less cards closed. RBI does not publish new cards.
- `credit_cards_jump` and `debit_cards_jump` mark a change of over 10% and 1 lakh cards in a month. Don't present those as normal growth.
- National "other" card payments are not the same as online. Only the bank-wise data has online.
- A query needed on first render must be added to `pageQueries.ts` for pre-rendering, and the site rebuild step added to `ingest-rbi.yml`.

## Out of scope for now

Charts, insights, and history before Dec 2024.
