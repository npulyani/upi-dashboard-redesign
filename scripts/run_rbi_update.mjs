/**
 * CI wrapper for the RBI update (see .github/workflows/ingest-rbi.yml).
 *
 * Re-reads the last five months of both RBI reports, compares them with the
 * database, and writes only rows that are new or that RBI has revised. Going
 * back that far covers late releases as well as corrections, so it needs no
 * state file and a missed run fixes itself. Exits 0 quietly when nothing changed.
 *
 * Usage:
 *   node scripts/run_rbi_update.mjs [--dry-run]
 *
 * Contract with the workflow (all optional locally):
 *   $GITHUB_OUTPUT       status=added|revised|unchanged|failed, title, issue_body_path
 *   $GITHUB_STEP_SUMMARY Markdown run summary
 *   $RUNNER_TEMP/rbi_issue_body.md  body for the notification issue
 */

import { appendFileSync, writeFileSync } from "fs";
import { join } from "path";
import {
  checkResult,
  connect,
  fetchMonths,
  findCardJumps,
  findChanges,
  monthLabel,
  save,
  toIndex,
} from "./rbi.mjs";

const MONTHS_BACK = 5;
const OVERDUE_AFTER = 2; // months late before a missing page counts as a fault
const dryRun = process.argv.includes("--dry-run");
const REPORT_NAMES = { psi: "National payments", banks: "Bank-wise cards" };

function finish(status, title, lines) {
  const body = [`**${title}**`, "", ...lines].join("\n");
  console.log(`\n=== ${title} ===\n${lines.join("\n")}`);
  const { GITHUB_ACTIONS, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, RUNNER_TEMP } = process.env;
  if (GITHUB_ACTIONS) {
    console.log(`::${status === "failed" ? "error" : "notice"}::${title}`);
  }
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, body + "\n");
  if (GITHUB_OUTPUT) {
    const bodyPath = join(RUNNER_TEMP ?? ".", "rbi_issue_body.md");
    writeFileSync(bodyPath, body);
    const oneLine = title.replace(/\s+/g, " ");
    appendFileSync(
      GITHUB_OUTPUT,
      `status=${status}\ntitle=${oneLine}\nissue_body_path=${bodyPath}\n`,
    );
  }
  process.exitCode = status === "failed" ? 1 : 0;
}

async function run() {
  const now = new Date(Date.now() + 5.5 * 3600 * 1000); // IST
  const last = toIndex(now.getUTCFullYear(), now.getUTCMonth() + 1) - 1;
  const months = Array.from({ length: MONTHS_BACK }, (_, i) => last - MONTHS_BACK + 1 + i);
  console.log(
    `${dryRun ? "[DRY RUN] " : ""}Checking RBI for ${monthLabel(months[0])} → ${monthLabel(last)} …`,
  );

  const result = await fetchMonths(months);
  const overdue = result.pending.filter((p) => p.index < last - OVERDUE_AFTER);
  if (overdue.length) {
    const list = overdue.map((p) => `${REPORT_NAMES[p.report]} ${monthLabel(p.index)}`);
    throw new Error(
      `Page not found: ${list.join(", ")}. RBI may have changed its page addresses (see REPORTS in scripts/rbi.mjs).`,
    );
  }

  const supabase = connect({ write: !dryRun });
  const warnings = await checkResult(supabase, result);
  const changes = await findChanges(supabase, result);

  const lines = [];
  for (const [report, name] of Object.entries(REPORT_NAMES)) {
    const { added, revised } = changes.months[report];
    if (added.length) lines.push(`- ${name}: added ${added.map(monthLabel).join(", ")}`);
    for (const { index, count } of revised) {
      lines.push(`- ${name}: RBI revised ${count} row(s) for ${monthLabel(index)}`);
    }
  }
  for (const p of result.pending) {
    lines.push(`- ${REPORT_NAMES[p.report]}: ${monthLabel(p.index)} is not published yet`);
  }

  const newMonths = [...new Set([...changes.months.psi.added, ...changes.months.banks.added])].sort(
    (a, b) => a - b,
  );
  const jumps = findCardJumps(result.banks).filter((j) =>
    changes.months.banks.added.some((index) => j.startsWith(`${monthLabel(index)} `)),
  );
  if (jumps.length) {
    lines.push("", "Large card-count changes, saved as RBI reported them:");
    lines.push(...jumps.map((j) => `- ${j}`));
  }
  if (warnings.length) lines.push("", "Warnings:", ...warnings.map((w) => `- ⚠ ${w}`));

  const changed = changes.psi.length + changes.banks.length > 0;
  if (changed && !dryRun) await save(supabase, changes);

  const prefix = dryRun ? "RBI data (dry run)" : "RBI data";
  if (newMonths.length) {
    finish("added", `${prefix}: ${newMonths.map(monthLabel).join(", ")} added`, lines);
  } else if (changed) {
    finish("revised", `${prefix}: revised by RBI`, lines);
  } else {
    finish("unchanged", `${prefix}: nothing new`, lines);
  }
}

try {
  await run();
} catch (err) {
  finish("failed", "RBI data: update FAILED", [
    err.message,
    "",
    "It is safe to re-run: the next run writes anything still missing.",
  ]);
}
