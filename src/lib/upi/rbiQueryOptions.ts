import { queryOptions } from "@tanstack/react-query";
import { supabase } from "../supabase";
import {
  RBI_BANK_METRICS,
  type RbiBankMetrics,
  type RbiBankRow,
  type RbiNationalPoint,
  type RbiSeriesKey,
} from "./rbi";

const HOUR = 60 * 60 * 1000;

// PostgREST caps responses at 1,000 rows, and both tables are larger than that.
const PAGE_SIZE = 1000;

async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
}

async function fetchRbiNational(keys: readonly RbiSeriesKey[]): Promise<RbiNationalPoint[]> {
  return fetchAllPages<RbiNationalPoint>((from, to) =>
    supabase
      .from("rbi_psi_monthly")
      .select("series_key, year, month, month_num, label, volume_mn, value_cr, count_lakh")
      .in("series_key", keys)
      .order("year", { ascending: true })
      .order("month_num", { ascending: true })
      .order("series_key", { ascending: true })
      .range(from, to),
  );
}

type RawBankRow = RbiBankMetrics & {
  bank_key: string;
  year: number;
  month: string;
  month_num: number;
  rbi_banks: { display_name: string; bank_group: string } | null;
};

/** Full bank-wise history. ATM, POS terminal and QR counts are left out until needed. */
async function fetchRbiBankRows(): Promise<RbiBankRow[]> {
  const columns = ["bank_key", "year", "month", "month_num", ...RBI_BANK_METRICS].join(", ");
  const raw = await fetchAllPages<RawBankRow>((from, to) =>
    supabase
      .from("rbi_bank_card_stats")
      .select(`${columns}, rbi_banks(display_name, bank_group)`)
      .order("year", { ascending: true })
      .order("month_num", { ascending: true })
      .order("bank_key", { ascending: true })
      .range(from, to),
  );
  return raw.map(({ rbi_banks, ...row }) => ({
    ...row,
    bank_name: rbi_banks?.display_name ?? row.bank_key,
    bank_group: rbi_banks?.bank_group ?? "",
  }));
}

export const rbiNationalQuery = (keys: readonly RbiSeriesKey[]) => {
  const sorted = [...keys].sort(); // same cache entry whatever the order
  return queryOptions({
    queryKey: ["upi", "rbi", "national", sorted],
    queryFn: () => fetchRbiNational(sorted),
    staleTime: HOUR,
  });
};

export const rbiBankCardsQuery = () =>
  queryOptions({
    queryKey: ["upi", "rbi", "banks"],
    queryFn: fetchRbiBankRows,
    staleTime: HOUR,
    gcTime: 24 * HOUR,
  });
