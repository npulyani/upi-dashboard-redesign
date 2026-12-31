/**
 * Types and calculations for RBI payments and card data. Pure functions only;
 * fetching lives in rbiQueryOptions.ts. Background: docs/rbi-data-plan.md.
 */

export interface MonthRef {
  year: number;
  month_num: number;
}

/** One national series in one month. Infrastructure series only have count_lakh. */
export interface RbiNationalPoint extends MonthRef {
  series_key: string;
  month: string;
  label: string;
  volume_mn: number | null;
  value_cr: number | null;
  count_lakh: number | null;
}

/**
 * The national series the planned charts need. The table holds 83; add others
 * from scripts/rbiMaps.mjs as required. "Other" card payments are mostly
 * online: only the bank-wise data separates online from other.
 */
export const RBI_SERIES = {
  upi: "payment_systems.2_6_upi",
  imps: "payment_systems.2_3_imps",
  neft: "payment_systems.2_5_neft",
  creditCards: "payment_systems.4_1_credit_cards",
  creditPos: "payment_systems.4_1_1_pos_based",
  creditOther: "payment_systems.4_1_2_others",
  debitCards: "payment_systems.4_2_debit_cards",
  debitPos: "payment_systems.4_2_1_pos_based",
  debitOther: "payment_systems.4_2_2_others",
  wallets: "payment_systems.5_1_wallets",
  retailTotal: "payment_systems.total_retail_payments_2_3_4_5_6",
  atmCash: "channels.3_cash_withdrawal_at_atms",
  creditCardsIssued: "infrastructure.1_1_credit_cards",
  debitCardsIssued: "infrastructure.1_2_debit_cards",
  posTerminals: "infrastructure.5_number_of_pos_terminals",
  upiQrCodes: "infrastructure.7_upi_qr",
} as const;

export type RbiSeriesKey = (typeof RBI_SERIES)[keyof typeof RBI_SERIES];

/**
 * Bank-wise figures as RBI reports them. Cards are month-end totals, _vol is a
 * number of transactions, _val_cr is ₹ crore. cc_ = credit, dc_ = debit.
 */
export const RBI_BANK_METRICS = [
  "credit_cards",
  "debit_cards",
  "cc_pos_vol",
  "cc_pos_val_cr",
  "cc_online_vol",
  "cc_online_val_cr",
  "cc_other_vol",
  "cc_other_val_cr",
  "cc_atm_vol",
  "cc_atm_val_cr",
  "dc_pos_vol",
  "dc_pos_val_cr",
  "dc_online_vol",
  "dc_online_val_cr",
  "dc_other_vol",
  "dc_other_val_cr",
  "dc_atm_vol",
  "dc_atm_val_cr",
] as const;

export type RbiBankMetrics = Record<(typeof RBI_BANK_METRICS)[number], number>;

export interface RbiBankRow extends MonthRef, RbiBankMetrics {
  bank_key: string;
  bank_name: string;
  bank_group: string;
  month: string;
}

interface CardDerived {
  /** POS + online + other, ₹ crore. Excludes cash withdrawals. */
  cc_spend_cr: number;
  dc_spend_cr: number;
  /**
   * This month's cards minus last month's: issued less closed, since RBI does
   * not publish new cards. Null when there is no previous month.
   */
  credit_cards_added: number | null;
  debit_cards_added: number | null;
}

export interface RbiBankPoint extends RbiBankRow, CardDerived {
  /** Card count moved over 10% and 1 lakh in a month: check before drawing conclusions. */
  credit_cards_jump: boolean;
  debit_cards_jump: boolean;
}

/** All banks combined. */
export interface RbiIndustryPoint extends MonthRef, RbiBankMetrics, CardDerived {
  month: string;
}

const monthIndex = (m: MonthRef) => m.year * 12 + m.month_num;

export function pctChange(
  current: number | null | undefined,
  previous: number | null | undefined,
): number | null {
  if (current == null || !previous) return null;
  return (current / previous - 1) * 100;
}

type NumericKey<T> = {
  [K in keyof T]-?: T[K] extends number | null ? K : never;
}[keyof T];

/**
 * Percentage change in one metric against `monthsBack` calendar months earlier
 * (1 = month over month, 12 = year over year). `series` is one bank or one
 * national series. Null when either month is missing or the base is zero.
 */
export function changeOver<T extends MonthRef>(
  series: readonly T[],
  at: MonthRef,
  metric: NumericKey<T>,
  monthsBack: number,
): number | null {
  const target = monthIndex(at);
  const valueAt = (index: number) =>
    series.find((p) => monthIndex(p) === index)?.[metric] as number | null | undefined;
  return pctChange(valueAt(target), valueAt(target - monthsBack));
}

function deriveCards(now: RbiBankMetrics, before: RbiBankMetrics | undefined): CardDerived {
  return {
    cc_spend_cr: now.cc_pos_val_cr + now.cc_online_val_cr + now.cc_other_val_cr,
    dc_spend_cr: now.dc_pos_val_cr + now.dc_online_val_cr + now.dc_other_val_cr,
    credit_cards_added: before ? now.credit_cards - before.credit_cards : null,
    debit_cards_added: before ? now.debit_cards - before.debit_cards : null,
  };
}

/** Same rule as findCardJumps in scripts/rbi.mjs. */
function isJump(added: number | null, before: number | undefined): boolean {
  if (added === null || before === undefined) return false;
  return Math.abs(added) > 1e5 && Math.abs(added) > before * 0.1;
}

export interface RbiBankCards {
  /** Newest month in the data, or null when there is none. */
  latest: (MonthRef & { month: string }) | null;
  /** bank_key -> its months, oldest first. */
  byBank: Map<string, RbiBankPoint[]>;
  /** All banks combined, oldest first. */
  industry: RbiIndustryPoint[];
  /** Every bank reporting in a month, in no particular order. */
  forMonth: (at: MonthRef) => RbiBankPoint[];
}

export function buildRbiBankCards(rows: readonly RbiBankRow[]): RbiBankCards {
  const sorted = [...rows].sort((a, b) => monthIndex(a) - monthIndex(b));
  const byBank = new Map<string, RbiBankPoint[]>();
  const byMonth = new Map<number, RbiBankPoint[]>();

  for (const row of sorted) {
    const series = byBank.get(row.bank_key) ?? [];
    // Only the month directly before counts; a gap means "unknown", not zero.
    const last = series.at(-1);
    const before = last && monthIndex(last) === monthIndex(row) - 1 ? last : undefined;
    const derived = deriveCards(row, before);
    const point: RbiBankPoint = {
      ...row,
      ...derived,
      credit_cards_jump: isJump(derived.credit_cards_added, before?.credit_cards),
      debit_cards_jump: isJump(derived.debit_cards_added, before?.debit_cards),
    };
    byBank.set(row.bank_key, [...series, point]);
    byMonth.set(monthIndex(row), [...(byMonth.get(monthIndex(row)) ?? []), point]);
  }

  const industry: RbiIndustryPoint[] = [];
  for (const points of byMonth.values()) {
    const { year, month, month_num } = points[0];
    const totals = Object.fromEntries(
      RBI_BANK_METRICS.map((m) => [m, points.reduce((sum, p) => sum + p[m], 0)]),
    ) as RbiBankMetrics;
    const last = industry.at(-1);
    const before =
      last && monthIndex(last) === monthIndex({ year, month_num }) - 1 ? last : undefined;
    industry.push({ year, month, month_num, ...totals, ...deriveCards(totals, before) });
  }

  const newest = industry.at(-1);
  return {
    latest: newest ? { year: newest.year, month: newest.month, month_num: newest.month_num } : null,
    byBank,
    industry,
    forMonth: (at) => byMonth.get(monthIndex(at)) ?? [],
  };
}

/** Splits fetched national rows into one oldest-first series per key. */
export function groupRbiNational(
  rows: readonly RbiNationalPoint[],
): Map<string, RbiNationalPoint[]> {
  const out = new Map<string, RbiNationalPoint[]>();
  for (const row of [...rows].sort((a, b) => monthIndex(a) - monthIndex(b))) {
    const series = out.get(row.series_key);
    if (series) series.push(row);
    else out.set(row.series_key, [row]);
  }
  return out;
}
