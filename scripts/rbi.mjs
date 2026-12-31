/**
 * Shared code for fetch_rbi.mjs (one month) and fetch_rbi_all.mjs (full range):
 * fetches RBI's Payment System Indicators (PSI) and bank-wise card statistics,
 * parses and checks them, and upserts into rbi_psi_monthly, rbi_banks and
 * rbi_bank_card_stats. See docs/rbi-data-plan.md.
 *
 * Reads the HTML report pages; RBI's XLSX host refuses scripted requests.
 * Nothing is written until every requested page has parsed cleanly.
 */

import { readFileSync } from "fs";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { BANKS, BANK_COLUMNS, PARTS, PSI_LABELS } from "./rbiMaps.mjs";

export const MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Earliest month we keep. Months are counted as year * 12 + (month_num - 1). */
export const FIRST_MONTH = toIndex(2024, 12);

export function toIndex(year, month_num) {
  return year * 12 + month_num - 1;
}

export function fromIndex(index) {
  const month_num = (index % 12) + 1;
  return { year: Math.floor(index / 12), month: MONTH_ABBR[month_num - 1], month_num };
}

export function monthLabel(index) {
  const { year, month } = fromIndex(index);
  return `${month} ${year}`;
}

// ---------------------------------------------------------------------------
// Page lookup. Page IDs have gone up by one a month, so we guess the ID from a
// known month, but the month always comes from the page title.
// ---------------------------------------------------------------------------
const BASE_URL = "https://www.rbi.org.in/Scripts/";
const REPORTS = {
  psi: {
    path: "PSIUserView.aspx?Id=",
    firstId: 43, // Dec 2024
    title: /Payment System Indicators - ([A-Za-z]+),?\s*(\d{4})/,
  },
  banks: {
    path: "ATMView.aspx?atmid=",
    firstId: 166, // Dec 2024
    title: /Statistics for the Month of ([A-Za-z]+),?\s*(\d{4})/i,
  },
};

async function getPage(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; data-ingest-script)" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      lastError = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }
  throw new Error(`Could not fetch ${url}: ${lastError.message}`);
}

/** Month index from the page title, or null. RBI misspells months ("Decmber"). */
export function titleMonth(html, report) {
  const m = html.match(REPORTS[report].title);
  if (!m) return null;
  const month_num = MONTH_ABBR.findIndex((a) => a.toLowerCase() === m[1].slice(0, 3).toLowerCase());
  return month_num < 0 ? null : toIndex(Number(m[2]), month_num + 1);
}

/** Returns { id, html }, or null when RBI has not published that month. */
async function findPage(report, index) {
  const { path, firstId } = REPORTS[report];
  const guess = firstId + index - FIRST_MONTH;
  for (const id of [guess, guess + 1, guess - 1, guess + 2, guess - 2]) {
    const html = await getPage(BASE_URL + path + id);
    if (titleMonth(html, report) === index) return { id, html };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------
const ENTITIES = { amp: "&", nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'" };

function cellText(html) {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/\s+/g, " ")
    .trim();
}

function tableRows(html) {
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => cellText(cell[1])),
  );
}

function parseNum(text) {
  const clean = text.replace(/,/g, "");
  return /^-?\d+(\.\d+)?$/.test(clean) ? Number(clean) : null;
}

const round = (n, places) => Number(n.toFixed(places));
const cleanLabel = (label) =>
  label
    .replace(/\s*[@$#*]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
const seriesKey = (part, label) =>
  `${part}.${label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")}`;

const sameMonth = (text, index) =>
  text.slice(0, 3).toLowerCase() === fromIndex(index).month.toLowerCase();

/**
 * One PSI page → rows for its own month plus the earlier months it restates.
 * Volumes are published in lakh; we store millions.
 */
export function parsePsi(html, index, source_id) {
  const where = `PSI ${monthLabel(index)}`;
  const seen = Object.fromEntries(PARTS.map((p) => [p, new Set()]));
  const headers = Object.fromEntries(PARTS.map((p) => [p, { months: false, yearAgo: false }]));
  const out = [];
  let part = null;

  for (const cells of tableRows(html)) {
    const heading = cells[0]?.match(/^PART\s+(I{1,3}|IV)\b/);
    if (heading) {
      part = PARTS[["I", "II", "III", "IV"].indexOf(heading[1])];
      continue;
    }
    if (!part) continue;

    // Header rows: confirm the columns are the months we think they are.
    const [prev, last] = cells.slice(-2);
    if (cells.length >= 2 && sameMonth(last, index) && sameMonth(prev, index - 1)) {
      headers[part].months = true;
      continue;
    }
    const ago = fromIndex(index - 12);
    if (cells.some((c) => c.startsWith(`${ago.year} `) && sameMonth(c.slice(5), index - 12))) {
      headers[part].yearAgo = true;
      continue;
    }

    const width = part === "infrastructure" || part === "international" ? 5 : 9;
    if (cells.length !== width || !cells[0] || parseNum(cells[0]) !== null) continue;
    if (cells.slice(1).every((c) => c === "")) continue; // section heading

    const label = cleanLabel(cells[0]);
    if (!PSI_LABELS[part].includes(label)) {
      throw new Error(`${where}: unknown series "${label}" in ${part}. Add it to rbiMaps.mjs.`);
    }
    if (seen[part].has(label)) throw new Error(`${where}: "${label}" appears twice in ${part}`);
    seen[part].add(label);

    const n = cells.slice(1).map(parseNum);
    if (n.includes(null)) throw new Error(`${where}: non-numeric value in "${label}" (${part})`);

    const add = (monthIndex, volume, value, count) => {
      if (monthIndex < FIRST_MONTH) return;
      out.push({
        ...fromIndex(monthIndex),
        series_key: seriesKey(part, label),
        part,
        label,
        volume_mn: volume == null ? null : round(volume / 10, 4),
        value_cr: value ?? null,
        count_lakh: count ?? null,
        source_id,
      });
    };
    if (part === "infrastructure") {
      add(index - 12, null, null, n[1]);
      add(index - 1, null, null, n[2]);
      add(index, null, null, n[3]);
    } else if (part === "international") {
      add(index - 1, n[0], n[2]);
      add(index, n[1], n[3]);
      // Last series on the page. An unrelated notes table follows it.
      if (label === "Total International Payments") part = null;
    } else {
      add(index - 12, n[1], n[5]);
      add(index - 1, n[2], n[6]);
      add(index, n[3], n[7]);
    }
  }

  for (const p of PARTS) {
    const missing = PSI_LABELS[p].filter((l) => !seen[p].has(l));
    if (missing.length) throw new Error(`${where}: missing from ${p}: ${missing.join("; ")}`);
    if (!headers[p].months || (p !== "international" && !headers[p].yearAgo)) {
      throw new Error(`${where}: column headings in ${p} are not the expected months`);
    }
  }
  return out;
}

const BANK_BY_NAME = new Map(BANKS.flatMap((b) => b.rbi_names.map((name) => [name, b])));
const BANK_HEADINGS = [
  "ATMs & CRMs|PoS|Micro ATMs|Bharat QR Codes|UPI QR Codes|Credit Cards|Debit Cards",
  "at PoS|Online (e-com)|Others|At ATM|at PoS|Online (e-com)|Others|ATM|PoS",
  Array(9).fill("Volume (in actuals)|Value (in Rs'000)").join("|"),
];

/**
 * One bank-wise page → { rows, warnings }. Transaction values are published in
 * ₹ thousand; we store ₹ crore. Counts and volumes are actual numbers.
 */
export function parseBanks(html, index, source_id) {
  const where = `Bank-wise ${monthLabel(index)}`;
  const table = tableRows(html);
  const joined = table.map((cells) => cells.join("|"));
  for (const heading of BANK_HEADINGS) {
    if (!joined.some((row) => row.includes(heading))) {
      throw new Error(`${where}: column headings have changed (expected "${heading}")`);
    }
  }

  const rows = [];
  const sums = BANK_COLUMNS.map(() => 0);
  const seen = new Set();
  let total = null;

  for (const cells of table) {
    if (cells.slice(0, 2).some((c) => /^(grand )?total/i.test(c))) {
      const n = cells.map(parseNum).filter((v) => v !== null);
      if (n.length === BANK_COLUMNS.length) total = n;
      continue;
    }
    if (!/^\d+$/.test(cells[0] ?? "") || !/[A-Za-z]/.test(cells[1] ?? "")) continue;

    const name = cells[1].toUpperCase();
    const bank = BANK_BY_NAME.get(name);
    if (!bank) throw new Error(`${where}: unknown bank "${name}". Add it to rbiMaps.mjs.`);
    if (seen.has(bank.bank_key)) throw new Error(`${where}: ${bank.bank_key} appears twice`);
    seen.add(bank.bank_key);

    const n = cells.slice(2).map(parseNum);
    if (n.length !== BANK_COLUMNS.length || n.includes(null)) {
      throw new Error(`${where}: "${name}" does not have 26 numeric columns`);
    }
    const row = { bank_key: bank.bank_key, ...fromIndex(index) };
    BANK_COLUMNS.forEach((col, i) => {
      sums[i] += n[i];
      row[col] = col.endsWith("_val_cr") ? round(n[i] / 1e4, 4) : n[i];
    });
    rows.push({ ...row, source_id });
  }

  if (!total) throw new Error(`${where}: RBI's total row not found`);
  const warnings = [];
  BANK_COLUMNS.forEach((col, i) => {
    if (Math.abs(sums[i] - total[i]) > Math.max(5, total[i] * 1e-4)) {
      warnings.push(`${where}: ${col} adds up to ${sums[i]}, but RBI's total is ${total[i]}`);
    }
  });
  return { rows, warnings };
}

// ---------------------------------------------------------------------------
// Fetch a list of months. A month that isn't out yet lands in `pending`.
// ---------------------------------------------------------------------------
export async function fetchMonths(indexes) {
  const psi = new Map();
  const banks = [];
  const pending = [];
  const warnings = [];
  const jobs = indexes.flatMap((index) => [
    { report: "psi", index },
    { report: "banks", index },
  ]);
  const pages = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      pages[i] = await findPage(jobs[i].report, jobs[i].index);
    }
  };
  await Promise.all([worker(), worker(), worker()]); // gentle on RBI's site

  // Oldest to newest, so a later publication replaces an earlier figure.
  jobs.forEach(({ report, index }, i) => {
    const page = pages[i];
    if (!page) {
      pending.push({ report, index });
    } else if (report === "psi") {
      for (const row of parsePsi(page.html, index, page.id)) psi.set(psiId(row), row);
    } else {
      const parsed = parseBanks(page.html, index, page.id);
      banks.push(...parsed.rows);
      warnings.push(...parsed.warnings);
    }
  });
  const byMonth = (a, b) => toIndex(a.year, a.month_num) - toIndex(b.year, b.month_num);
  return { psi: [...psi.values()].sort(byMonth), banks, pending, warnings };
}

const psiId = (r) => `${r.year}-${r.month_num}-${r.series_key}`;
const pctDiff = (a, b) => (b ? Math.abs(a / b - 1) * 100 : 0);

/** The two reports cover the same card totals, so they should agree. */
export function compareReports(psi, banks) {
  const values = new Map(psi.map((r) => [psiId(r), r.value_cr]));
  const months = new Set(banks.map((r) => toIndex(r.year, r.month_num)));
  const pairs = [
    ["cc_pos_val_cr", "payment_systems.4_1_1_pos_based"],
    ["dc_pos_val_cr", "payment_systems.4_2_1_pos_based"],
    ["cc_atm_val_cr", "channels.3_1_using_credit_cards"],
    ["dc_atm_val_cr", "channels.3_2_using_debit_cards"],
  ];
  const warnings = [];
  for (const index of months) {
    const { year, month_num } = fromIndex(index);
    const rows = banks.filter((r) => r.year === year && r.month_num === month_num);
    for (const [col, series_key] of pairs) {
      const national = values.get(psiId({ year, month_num, series_key }));
      if (national == null) continue;
      const sum = rows.reduce((acc, r) => acc + r[col], 0);
      if (pctDiff(sum, national) > 0.5) {
        warnings.push(
          `${monthLabel(index)}: ${col} is ${Math.round(sum)} by bank but ${national} nationally`,
        );
      }
    }
  }
  return warnings;
}

/** Month-on-month card count changes over 10% and 1 lakh. Kept as reported. */
export function findCardJumps(banks) {
  const byId = new Map(banks.map((r) => [`${r.bank_key}-${toIndex(r.year, r.month_num)}`, r]));
  const jumps = [];
  for (const row of banks) {
    const index = toIndex(row.year, row.month_num);
    const before = byId.get(`${row.bank_key}-${index - 1}`);
    if (!before) continue;
    for (const col of ["credit_cards", "debit_cards"]) {
      const change = Math.abs(row[col] - before[col]);
      if (change > 1e5 && change > before[col] * 0.1) {
        jumps.push(`${monthLabel(index)} ${row.bank_key} ${col}: ${before[col]} → ${row[col]}`);
      }
    }
  }
  return jumps;
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------
function loadEnv() {
  const env = {};
  try {
    const raw = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  } catch {
    // fall through to process.env
  }
  return env;
}

/** Writing needs the service-role key: the public key can only read. */
export function connect({ write }) {
  const env = { ...process.env, ...loadEnv() };
  const url = env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || (write ? null : env.VITE_SUPABASE_ANON_KEY);
  if (!url || !key) {
    throw new Error("Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  }
  return createClient(url, key, { realtime: { transport: ws } });
}

/** RBI's UPI totals against NPCI's, which we already hold. */
export async function compareWithNpci(supabase, psi) {
  const upi = psi.filter((r) => r.series_key === "payment_systems.2_6_upi");
  const { data, error } = await supabase
    .from("upi_p2p_p2m")
    .select("year, month_num, total_volume_mn, total_value_cr")
    .gte("year", 2024);
  if (error) throw new Error(`Could not read upi_p2p_p2m: ${error.message}`);
  const npci = new Map(data.map((r) => [toIndex(r.year, r.month_num), r]));
  const warnings = [];
  let compared = 0;
  for (const row of upi) {
    const index = toIndex(row.year, row.month_num);
    const other = npci.get(index);
    if (!other) continue;
    compared++;
    const vol = pctDiff(row.volume_mn, Number(other.total_volume_mn));
    const val = pctDiff(row.value_cr, Number(other.total_value_cr));
    if (vol > 1 || val > 1) {
      warnings.push(
        `${monthLabel(index)}: UPI differs from NPCI by ${vol.toFixed(2)}% (volume), ${val.toFixed(2)}% (value)`,
      );
    }
  }
  return { compared, warnings };
}

async function upsert(supabase, table, rows, onConflict) {
  const updated_at = new Date().toISOString();
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((r) => ({ ...r, updated_at }));
    const { error } = await supabase.from(table).upsert(chunk, { onConflict });
    if (error) throw new Error(`Upsert into ${table} failed: ${error.message}`);
  }
}

async function readStored(supabase, table, columns, minYear) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from(table)
      .select(columns.join(", "))
      .gte("year", minYear)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(`Could not read ${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

/** Drops PSI rows where the database already holds a newer publication. */
async function withoutOlder(supabase, psi) {
  if (psi.length === 0) return psi;
  const columns = ["year", "month_num", "series_key", "source_id"];
  const minYear = Math.min(...psi.map((r) => r.year));
  const rows = await readStored(supabase, "rbi_psi_monthly", columns, minYear);
  const stored = new Map(rows.map((r) => [psiId(r), r.source_id]));
  return psi.filter((r) => r.source_id >= (stored.get(psiId(r)) ?? 0));
}

/**
 * Compares fetched rows with the database. Returns only the rows to write, plus
 * which months are new and which were revised, per report.
 */
export async function findChanges(supabase, { psi, banks }) {
  const compare = async (rows, table, idColumn, valueColumns) => {
    if (rows.length === 0) return { rows: [], added: [], revised: [] };
    const id = (r) => `${toIndex(r.year, r.month_num)}|${r[idColumn]}`;
    const columns = ["year", "month_num", idColumn, "source_id", ...valueColumns];
    const minYear = Math.min(...rows.map((r) => r.year));
    const storedRows = await readStored(supabase, table, columns, minYear);
    const stored = new Map(storedRows.map((r) => [id(r), r]));
    const storedMonths = new Set(storedRows.map((r) => toIndex(r.year, r.month_num)));
    const same = (a, b) => (a == null || b == null ? a == b : Number(a) === Number(b));

    const changed = rows.filter((r) => {
      const old = stored.get(id(r));
      if (!old) return true;
      return r.source_id >= old.source_id && valueColumns.some((c) => !same(r[c], old[c]));
    });
    const counts = new Map();
    for (const r of changed) {
      const index = toIndex(r.year, r.month_num);
      counts.set(index, (counts.get(index) ?? 0) + 1);
    }
    const months = [...counts.keys()].sort((a, b) => a - b);
    return {
      rows: changed,
      added: months.filter((m) => !storedMonths.has(m)),
      revised: months
        .filter((m) => storedMonths.has(m))
        .map((index) => ({ index, count: counts.get(index) })),
    };
  };
  const national = await compare(psi, "rbi_psi_monthly", "series_key", [
    "volume_mn",
    "value_cr",
    "count_lakh",
  ]);
  const byBank = await compare(banks, "rbi_bank_card_stats", "bank_key", BANK_COLUMNS);
  return {
    psi: national.rows,
    banks: byBank.rows,
    months: {
      psi: { added: national.added, revised: national.revised },
      banks: { added: byBank.added, revised: byBank.revised },
    },
  };
}

export async function save(supabase, { psi, banks }) {
  const current = await withoutOlder(supabase, psi);
  await upsert(supabase, "rbi_banks", BANKS, "bank_key");
  await upsert(supabase, "rbi_psi_monthly", current, "year,month_num,series_key");
  await upsert(supabase, "rbi_bank_card_stats", banks, "bank_key,year,month_num");
  return { psi: current.length, banks: banks.length };
}

/** Runs every cross-check on what fetchMonths returned; prints and returns warnings. */
export async function checkResult(supabase, result) {
  const npci = await compareWithNpci(supabase, result.psi);
  const warnings = [
    ...result.warnings,
    ...compareReports(result.psi, result.banks),
    ...npci.warnings,
  ];
  console.log(`National rows: ${result.psi.length}   Bank rows: ${result.banks.length}`);
  console.log(`UPI checked against NPCI for ${npci.compared} month(s)`);
  for (const w of warnings) console.warn(`⚠ ${w}`);
  return warnings;
}

/** Checks, prints and (unless dryRun) saves what fetchMonths returned. */
export async function checkAndSave(result, { dryRun }) {
  const supabase = connect({ write: !dryRun });
  await checkResult(supabase, result);
  const jumps = findCardJumps(result.banks);
  if (jumps.length) {
    console.log(`\nLarge card-count changes (${jumps.length}, kept as RBI reported them):`);
    for (const j of jumps) console.log(`  ${j}`);
  }
  if (dryRun) {
    console.log("\n[DRY RUN] Nothing written to the database.");
    return;
  }
  const saved = await save(supabase, result);
  console.log(`\nSaved ${saved.psi} national rows and ${saved.banks} bank rows.`);
}
