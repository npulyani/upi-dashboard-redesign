/**
 * Per-month update: fetches RBI's national payment series and bank-wise card
 * statistics for one month. The national page also restates the previous month
 * and the same month a year earlier; those rows are updated too, unless the
 * database already holds a newer publication.
 *
 * Usage:
 *   node scripts/fetch_rbi.mjs --year 2026 --month Nov [--dry-run]
 *
 * Reads credentials from .env.local. Run add_rbi_data.sql first. For the full
 * range, use fetch_rbi_all.mjs.
 */

import { FIRST_MONTH, MONTH_ABBR, checkAndSave, fetchMonths, monthLabel, toIndex } from "./rbi.mjs";

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const dryRun = args.includes("--dry-run");
const year = Number(option("--year"));
const month_num = MONTH_ABBR.indexOf(option("--month")) + 1;
const index = toIndex(year, month_num);

if (!Number.isInteger(year) || month_num === 0 || index < FIRST_MONTH) {
  console.error("Usage: node scripts/fetch_rbi.mjs --year 2026 --month Nov [--dry-run]");
  console.error(`Earliest month: ${monthLabel(FIRST_MONTH)}`);
  process.exit(1);
}

try {
  console.log(`${dryRun ? "[DRY RUN] " : ""}Fetching RBI data for ${monthLabel(index)} …`);
  const result = await fetchMonths([index]);
  for (const p of result.pending) {
    console.warn(`No data returned: ${p.report} for ${monthLabel(p.index)} is not published yet.`);
  }
  if (result.pending.length < 2) await checkAndSave(result, { dryRun });
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
