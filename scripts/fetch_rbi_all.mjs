/**
 * Bulk load: fetches RBI's national payment series and bank-wise card
 * statistics for Dec 2024 → latest published month.
 *
 * Usage:
 *   node scripts/fetch_rbi_all.mjs [--dry-run] [--write-csv]
 *
 * --dry-run    fetch and check only; also compares against data/rbi/*.csv
 * --write-csv  refresh the snapshot in data/rbi/
 *
 * Reads credentials from .env.local. Run add_rbi_data.sql first.
 */

import { readFileSync, writeFileSync } from "fs";
import { FIRST_MONTH, checkAndSave, fetchMonths, monthLabel, toIndex } from "./rbi.mjs";
import { BANK_COLUMNS } from "./rbiMaps.mjs";

const dryRun = process.argv.includes("--dry-run");
const writeCsv = process.argv.includes("--write-csv");

const SNAPSHOTS = {
  psi: {
    file: new URL("../data/rbi/psi_monthly.csv", import.meta.url),
    columns: [
      ...["year", "month", "month_num", "series_key", "part", "label"],
      ...["volume_mn", "value_cr", "count_lakh", "source_id"],
    ],
    key: ["year", "month_num", "series_key"],
  },
  banks: {
    file: new URL("../data/rbi/bank_card_stats.csv", import.meta.url),
    columns: ["year", "month", "month_num", "bank_key", ...BANK_COLUMNS, "source_id"],
    key: ["year", "month_num", "bank_key"],
  },
};

// No value contains a comma or quote (labels and keys are fixed in rbiMaps.mjs).
function toCsv(rows, columns) {
  const lines = rows.map((r) => columns.map((c) => r[c] ?? "").join(","));
  return [columns.join(","), ...lines].join("\n") + "\n";
}

/** Rows added, removed or changed since the snapshot was saved. */
function compareSnapshot(rows, { file, columns, key }) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return "no snapshot to compare with";
  }
  const keyColumns = key.map((k) => columns.indexOf(k));
  const index = (csv) => {
    const lines = csv.trim().split(/\r?\n/).slice(1);
    return new Map(lines.map((l) => [keyColumns.map((i) => l.split(",")[i]).join("|"), l]));
  };
  const before = index(text);
  const after = index(toCsv(rows, columns));
  const added = [...after.keys()].filter((k) => !before.has(k)).length;
  const removed = [...before.keys()].filter((k) => !after.has(k)).length;
  const changed = [...after].filter(([k, l]) => before.has(k) && before.get(k) !== l).length;
  return `${added} added, ${removed} removed, ${changed} changed`;
}

try {
  const now = new Date(Date.now() + 5.5 * 3600 * 1000); // IST
  const lastMonth = toIndex(now.getUTCFullYear(), now.getUTCMonth() + 1) - 1;
  const months = [];
  for (let i = FIRST_MONTH; i <= lastMonth; i++) months.push(i);

  console.log(
    `${dryRun ? "[DRY RUN] " : ""}Fetching RBI data, ${monthLabel(FIRST_MONTH)} → ${monthLabel(lastMonth)} …`,
  );
  const result = await fetchMonths(months);

  // Only the newest months may be unpublished. A hole further back is a fault.
  for (const { report, index } of result.pending) {
    if (index < lastMonth - 2) {
      throw new Error(`${report}: page for ${monthLabel(index)} not found`);
    }
    console.log(`Not published yet: ${report} ${monthLabel(index)}`);
  }

  await checkAndSave(result, { dryRun });

  for (const [name, snapshot] of Object.entries(SNAPSHOTS)) {
    console.log(`Snapshot ${name}: ${compareSnapshot(result[name], snapshot)}`);
    if (writeCsv) writeFileSync(snapshot.file, toCsv(result[name], snapshot.columns));
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
