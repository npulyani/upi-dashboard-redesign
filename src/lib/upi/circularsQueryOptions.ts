import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { supabase } from "../supabase";
import { CircularRow } from "./types";
import { NEW_BADGE_EPOCH, NEW_WINDOW_DAYS } from "./circularText";
import type { SearchQuery } from "./circularSearchQuery";
import { topicById, type CircularTopicId } from "./circularTopics";

const HOUR = 60 * 60 * 1000;

export const CIRCULARS_PAGE_SIZE = 20;

// List page: keep the paginated payload small — no content_text (it made
// every page ~90KB+; keyword-search snippets now come from the client-side
// corpus, see circularsSearch.ts) and no summary jsonb, not rendered on the
// row line.
const CIRCULAR_LIST_COLUMNS =
  "id, npci_id, oc_number, oc_base, oc_name, file_name, doc_reference, doc_date, query_year, ocr_status, storage_path, source_url, created_at";

// Detail page: single-row fetch, fine to pull the full summary jsonb.
const CIRCULAR_DETAIL_COLUMNS =
  "id, npci_id, oc_number, oc_base, oc_name, file_name, doc_reference, doc_date, query_year, ocr_status, content_text, storage_path, source_url, summary, summary_model, summary_at, summary_status";

// Query parsing lives in a pure module (no Supabase import) so it can be
// checked in isolation; re-exported here for existing importers.
export { classifySearch, type SearchQuery } from "./circularSearchQuery";

// Addenda are no longer nested/hidden under their parent — every row (primary
// or addendum) is its own top-level list entry, sorted by its own doc_date.
// This lightweight index is the cross-reference: a full-table scan of just
// the columns needed to link a primary <-> its addenda in either direction,
// cached long-lived like circularYearsQuery. Reused as-is on both the list
// page (badges) and the detail page (banner/section) — one query, one cache
// entry, React Query dedupes it.
export interface CircularFamilyMember {
  id: number;
  oc_number: string;
  oc_base: string;
  oc_name: string | null;
  doc_date: string | null;
}

async function fetchCircularFamilyIndex(): Promise<CircularFamilyMember[]> {
  const { data, error } = await supabase
    .from("npci_circulars")
    .select("id, oc_number, oc_base, oc_name, doc_date")
    .not("oc_number", "is", null)
    .not("oc_base", "is", null)
    // Same order as fetchCircularByKey: the first row per oc_number owns /oc-<n>.
    .order("doc_date", { ascending: true, nullsFirst: false })
    .order("id", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CircularFamilyMember[];
}

// Every circular's lightweight metadata + its summary category and references
// (~250 rows, a few KB). Drives topic filtering of keyword-search results,
// search suggestions' empty state, and the detail page's related-circulars
// panel ("referenced by" needs the whole table's references).
export interface CircularMeta {
  id: number;
  oc_number: string | null;
  oc_base: string | null;
  oc_name: string | null;
  file_name: string;
  doc_reference: string | null;
  doc_date: string | null;
  created_at: string | null;
  category: string | null;
  refs: string[] | null;
}

async function fetchCircularMetaIndex(): Promise<CircularMeta[]> {
  const { data, error } = await supabase
    .from("npci_circulars")
    .select(
      "id, oc_number, oc_base, oc_name, file_name, doc_reference, doc_date, created_at, category:summary->>category, refs:summary->references",
    )
    .order("doc_date", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as unknown as CircularMeta[];
}

export const circularMetaIndexQuery = () =>
  queryOptions({
    queryKey: ["upi", "circularMetaIndex"],
    queryFn: fetchCircularMetaIndex,
    staleTime: HOUR,
  });

export const circularFamilyIndexQuery = () =>
  queryOptions({
    queryKey: ["upi", "circularFamilyIndex"],
    queryFn: fetchCircularFamilyIndex,
    staleTime: 24 * HOUR,
  });

async function fetchCircularsPage({
  pageParam,
  year,
  search,
  topic,
}: {
  pageParam: number;
  year: number | null;
  search: SearchQuery | null;
  topic: CircularTopicId | null;
}): Promise<CircularRow[]> {
  // Browse + OC-number lookup only. Free-text keyword search never reaches
  // this query — it runs entirely in the browser over the downloaded corpus
  // (circularsSearch.ts / useCircularsSearch).
  let q = supabase
    .from("npci_circulars")
    .select(CIRCULAR_LIST_COLUMNS)
    .order("doc_date", { ascending: false, nullsFirst: false })
    .range(pageParam, pageParam + CIRCULARS_PAGE_SIZE - 1);

  if (year != null) {
    q = q.or(
      `and(doc_date.gte.${year}-01-01,doc_date.lte.${year}-12-31),and(doc_date.is.null,query_year.eq.${year})`,
    );
  }
  if (search?.mode === "oc_number") {
    q = q.eq("oc_base", search.base);
  }
  const t = topicById(topic);
  if (t) {
    q = q.in("summary->>category", [...t.categories]);
  }

  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as CircularRow[];
}

export function circularsInfiniteQuery(
  year: number | null,
  search: SearchQuery | null,
  topic: CircularTopicId | null = null,
) {
  return infiniteQueryOptions({
    queryKey: [
      "upi",
      "circulars",
      year ?? "all",
      search?.mode ?? "none",
      search?.mode === "oc_number" ? search.base : (search?.term ?? ""),
      topic ?? "all-topics",
    ],
    queryFn: ({ pageParam }) => fetchCircularsPage({ pageParam, year, search, topic }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length < CIRCULARS_PAGE_SIZE ? undefined : allPages.length * CIRCULARS_PAGE_SIZE,
    staleTime: HOUR,
    gcTime: 24 * HOUR,
  });
}

async function fetchCircularYears(): Promise<number[]> {
  const { data, error } = await supabase.from("npci_circulars").select("doc_date, query_year");
  if (error) throw error;
  const years = new Set<number>();
  for (const r of data ?? []) {
    years.add(r.doc_date ? new Date(r.doc_date).getFullYear() : r.query_year);
  }
  return Array.from(years).sort((a, b) => b - a);
}

export const circularYearsQuery = () =>
  queryOptions({
    queryKey: ["upi", "circularYears"],
    queryFn: fetchCircularYears,
    staleTime: 24 * HOUR,
  });

// Not every row has an oc_number (a handful of general NPCI notices carry no OC
// reference) — those route/link by a synthetic "id-<npci_id>" key instead so
// they're still individually reachable.
//
// NPCI has also reused numbers (two different OC 97s and OC 99s). The earliest
// row owns the plain number; the rest are reachable by "id-<id>". Which row owns
// a number needs the whole table, so link via CircularFamily.keyFor where the
// family index is loaded.
export function circularRouteKey(row: Pick<CircularRow, "oc_number" | "id">): string {
  return row.oc_number ?? `id-${row.id}`;
}

async function fetchCircularByKey(key: string): Promise<CircularRow | null> {
  const idMatch = key.match(/^id-(\d+)$/);
  const q = supabase.from("npci_circulars").select(CIRCULAR_DETAIL_COLUMNS);
  const { data, error } = idMatch
    ? await q.eq("id", Number(idMatch[1])).maybeSingle()
    : await q
        .eq("oc_number", key)
        // Numbers can repeat, and maybeSingle() errors on more than one row.
        .order("doc_date", { ascending: true, nullsFirst: false })
        .order("id", { ascending: true })
        .limit(1)
        .maybeSingle();
  if (error) throw error;
  return data as CircularRow | null;
}

export const circularQuery = (key: string) =>
  queryOptions({
    queryKey: ["upi", "circular", key],
    queryFn: () => fetchCircularByKey(key),
    staleTime: HOUR,
  });

// Homepage banner + nav badge. Same NEW_WINDOW_DAYS-since-created_at window as
// the list page's "New" badge (isNewCircular) — count-only via head:true so it
// never pulls circular rows just to show a number.
async function fetchNewCircularsCount(days = NEW_WINDOW_DAYS): Promise<number> {
  const threshold = Math.max(NEW_BADGE_EPOCH, Date.now() - days * 86_400_000);
  const { count, error } = await supabase
    .from("npci_circulars")
    .select("id", { count: "exact", head: true })
    .gte("created_at", new Date(threshold).toISOString());
  if (error) throw error;
  return count ?? 0;
}

// Homepage "Latest circulars" module: the newest few by publication date, with
// just the summary's one-liner (PostgREST json path + alias), not the full jsonb.
async function fetchLatestCirculars(limit: number): Promise<CircularRow[]> {
  const { data, error } = await supabase
    .from("npci_circulars")
    .select(`${CIRCULAR_LIST_COLUMNS}, tldr:summary->>tldr`)
    .order("doc_date", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as CircularRow[];
}

export const latestCircularsQuery = (limit = 3) =>
  queryOptions({
    queryKey: ["upi", "latestCirculars", limit],
    queryFn: () => fetchLatestCirculars(limit),
    staleTime: HOUR,
  });

export const newCircularsCountQuery = () =>
  queryOptions({
    queryKey: ["upi", "newCircularsCount"],
    queryFn: () => fetchNewCircularsCount(),
    staleTime: HOUR,
  });
