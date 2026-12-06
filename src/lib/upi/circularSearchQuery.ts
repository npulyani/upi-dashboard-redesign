// Pure query parsing for circular search — no Supabase import, so it can be
// unit-checked in isolation (see scripts/check_ux_phase1.mjs).

export type SearchQuery =
  | { mode: "oc_number"; base: string; full: string | null }
  | { mode: "keyword"; term: string };

// Same separator-class broadening as scripts/parseOc.mjs (scripts/ isn't
// importable from src/ — separate Node/browser build contexts — so this is a
// deliberate duplication, keep the two in sync) so a query like "OC-100" or
// "OC/76" resolves to the same "OC <n><letter?>" shape used to populate
// oc_number/oc_base, instead of silently falling through to a keyword search.
// Requires the whole trimmed input to look like an OC reference — free text
// like "duplicate transaction" falls through to keyword search.
//
// Covers: "163", "oc163", "OC 163", "OC-163", "oc 163", "OC No. 163",
// "OC 100A", "100 a".
const OC_QUERY_RE = /^(?:oc[\s.\-/]*(?:no\.?)?[\s.\-/]*)?(\d{1,4})[\s-]?([a-z])?$/i;

export function classifySearch(raw: string): SearchQuery | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const m = trimmed.match(OC_QUERY_RE);
  if (m) {
    const base = `OC ${m[1]}`;
    const full = m[2] ? `${base}${m[2].toUpperCase()}` : null;
    return { mode: "oc_number", base, full };
  }
  return { mode: "keyword", term: trimmed };
}

/** Canonical form sent as `normalized_query`: "OC 163", "OC 100A", or the lower-cased keyword. */
export function normalizedQuery(q: SearchQuery): string {
  return q.mode === "oc_number" ? (q.full ?? q.base) : q.term.toLowerCase().replace(/\s+/g, " ");
}

/** The oc_number an OC query points at exactly ("163" → "OC 163", "100a" → "OC 100A"). */
export function exactOcNumber(q: SearchQuery | null): string | null {
  return q?.mode === "oc_number" ? (q.full ?? q.base) : null;
}

/**
 * Exact-number fast path: for an OC query, move the exact match to the top and
 * keep the rest of its series (100 → 100, then 100A, 100B) in OC order.
 * Keyword results keep their relevance order.
 */
export function sortForQuery<T extends { oc_number: string | null }>(
  rows: T[],
  q: SearchQuery | null,
): T[] {
  const exact = exactOcNumber(q);
  if (!exact) return rows;
  const rank = (r: T) => (r.oc_number === exact ? 0 : 1);
  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.oc_number ?? "").localeCompare(b.oc_number ?? "", "en", { numeric: true }),
  );
}
