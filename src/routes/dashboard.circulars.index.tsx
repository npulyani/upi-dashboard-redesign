import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BentoCard, CardLabel } from "@/components/upi/BentoCard";
import {
  CircularSearchBox,
  type SearchSuggestion,
} from "@/components/upi/circulars/CircularSearchBox";
import { CircularTopicPills } from "@/components/upi/circulars/CircularTopicPills";
import { CircularYearPills } from "@/components/upi/circulars/CircularYearPills";
import { CircularListItem } from "@/components/upi/circulars/CircularListItem";
import { SubscribeCard } from "@/components/upi/circulars/SubscribeCard";
import {
  useCircularFamily,
  type CircularFamily,
  useCircularMetaIndex,
  useCircularsInfinite,
  useCircularsSearch,
  useCircularYears,
} from "@/lib/upi/hooks";
import { useDebouncedValue } from "@/lib/useDebouncedValue";
import { Badge } from "@/components/ui/badge";
import {
  classifySearch,
  exactOcNumber,
  normalizedQuery,
  sortForQuery,
} from "@/lib/upi/circularSearchQuery";
import { circularSlug } from "@/lib/upi/slugs";
import { circularDisplayName, NEW_WINDOW_DAYS } from "@/lib/upi/circularText";
import { topicById, topicForCategory, type CircularTopicId } from "@/lib/upi/circularTopics";
import { TRENDING_CIRCULAR } from "@/lib/upi/trending";
import { analytics, type TopicFilterMethod } from "@/lib/analytics";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/dashboard/circulars/")({
  // ?topic=limits — the topic filter lives in the URL so the circular page's
  // topic chip can link straight to a filtered list.
  validateSearch: (search: Record<string, unknown>): { topic?: CircularTopicId } => {
    const t = topicById(typeof search.topic === "string" ? search.topic : null);
    return t ? { topic: t.id } : {};
  },
  head: () =>
    pageHead({
      title: "NPCI UPI Circulars: Search Every OC by Number or Topic",
      description:
        "Search and browse every NPCI UPI operating circular (OC) since 2016, with plain-English summaries, full text, addenda and links to the original PDFs.",
      path: "/dashboard/circulars",
    }),
  component: CircularsPage,
});

// Keyword results are fully local, so "pagination" is just a render cap that
// the scroll sentinel bumps.
const SEARCH_RENDER_CHUNK = 50;

function toSuggestion(
  r: {
    id: number;
    oc_number: string | null;
    oc_name: string | null;
    file_name: string;
    doc_reference: string | null;
    doc_date: string | null;
  },
  keyFor: CircularFamily["keyFor"],
): SearchSuggestion {
  return {
    key: keyFor(r),
    oc: r.oc_number,
    title: circularDisplayName({ ...r, content_text: null }),
    date: r.doc_date,
  };
}

function CircularsPage() {
  const [rawSearch, setRawSearch] = useState("");
  // Keyword search is an in-memory index lookup — the short debounce only
  // smooths render churn, there's no network round-trip behind it.
  const debouncedSearch = useDebouncedValue(rawSearch, 120);
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  // Flips true on first focus of the search box, prefetching the corpus so
  // the index is usually ready by the first keystroke.
  const [searchIntent, setSearchIntent] = useState(false);

  const topic = Route.useSearch({ select: (s) => s.topic ?? null });
  const navigate = useNavigate();
  const setTopic = useCallback(
    (t: CircularTopicId | null, method: TopicFilterMethod) => {
      analytics.circularTopicFilterChanged(t, method);
      void navigate({ to: "/dashboard/circulars", search: t ? { topic: t } : {}, replace: true });
    },
    [navigate],
  );

  const searchQuery = useMemo(() => classifySearch(debouncedSearch), [debouncedSearch]);
  const isKeywordSearch = searchQuery?.mode === "keyword";
  const years = useCircularYears();
  const family = useCircularFamily();

  // Browse + OC-number lookup stay on the paginated DB query; keyword mode
  // pauses it and searches the client-side corpus instead.
  const dbSearch = searchQuery?.mode === "oc_number" ? searchQuery : null;
  const db = useCircularsInfinite(selectedYear, dbSearch, !isKeywordSearch, topic);
  // Topic filtering for keyword results (the corpus has no category) and
  // the search panel's "Latest" list.
  const meta = useCircularMetaIndex();
  const categoryById = useMemo(() => new Map(meta.map((m) => [m.id, m.category])), [meta]);
  const local = useCircularsSearch(
    isKeywordSearch ? searchQuery.term : "",
    selectedYear,
    searchIntent || isKeywordSearch,
  );

  // Every row (primary or addendum) is its own list entry, already sorted —
  // doc_date-desc from the DB for browse, BM25 relevance for keyword search.
  // An OC-number query puts the exact match first ("100" → 100, 100A, 100B).
  const rows = useMemo(() => {
    const t = topicById(topic);
    const base =
      isKeywordSearch && t
        ? local.rows.filter((r) => topicForCategory(categoryById.get(r.id))?.id === t.id)
        : isKeywordSearch
          ? local.rows
          : db.rows;
    return sortForQuery(base, searchQuery);
  }, [isKeywordSearch, local.rows, db.rows, searchQuery, topic, categoryById]);

  const [visibleCount, setVisibleCount] = useState(SEARCH_RENDER_CHUNK);
  useEffect(() => {
    setVisibleCount(SEARCH_RENDER_CHUNK);
  }, [debouncedSearch, selectedYear, topic]);
  const visibleRows = isKeywordSearch ? rows.slice(0, visibleCount) : rows;

  const isPending = isKeywordSearch ? local.isLoadingEngine : db.isPending;
  const isError = isKeywordSearch ? local.isError : db.isError;
  const errorMessage = isKeywordSearch
    ? "Search is unavailable right now — try again in a moment."
    : ((db.error as { message?: string } | null)?.message ?? "Unknown error");
  const hasMore = isKeywordSearch ? rows.length > visibleCount : db.hasNextPage;

  useEffect(() => {
    analytics.circularsPageViewed();
  }, []);

  // ── Search analytics: one event per completed search ─────────────────────
  // Results render off the 120ms debounce, but circular_search_performed only
  // fires after 600ms without typing — or right away on Enter / a result
  // click — and never twice for the same normalized query in a row.
  const analyticsSearch = useDebouncedValue(rawSearch, 600);
  const lastLoggedRef = useRef<string | null>(null);
  // `rows` reflect `debouncedSearch` once its lookup has resolved.
  const resultsSettled = !!searchQuery && !isPending && !isError;

  const logSearch = useCallback(() => {
    if (!searchQuery || !resultsSettled) return;
    const normalized = normalizedQuery(searchQuery);
    if (lastLoggedRef.current === normalized) return;
    lastLoggedRef.current = normalized;
    const query = debouncedSearch.trim();
    analytics.circularSearchPerformed(searchQuery.mode, query, {
      results_count: rows.length,
      normalized_query: normalized,
    });
    if (rows.length === 0) analytics.circularSearchNoResults(query);
  }, [searchQuery, resultsSettled, debouncedSearch, rows.length]);

  useEffect(() => {
    if (!rawSearch.trim()) lastLoggedRef.current = null; // cleared → next search counts again
  }, [rawSearch]);

  useEffect(() => {
    // Only once typing has paused 600ms AND the visible results are for that text.
    if (analyticsSearch.trim() && analyticsSearch === rawSearch && debouncedSearch === rawSearch) {
      logSearch();
    }
  }, [analyticsSearch, rawSearch, debouncedSearch, logSearch]);

  const searchIsCurrent = debouncedSearch === rawSearch;

  const suggestions = useMemo(
    () =>
      searchIsCurrent && resultsSettled
        ? rows.slice(0, 5).map((r) => toSuggestion(r, family.keyFor))
        : null,
    [searchIsCurrent, resultsSettled, rows, family],
  );
  const latest = useMemo(
    () => meta.slice(0, 4).map((r) => toSuggestion(r, family.keyFor)),
    [meta, family],
  );

  // Enter: open the exact OC match (or the only result); otherwise just
  // record the search immediately.
  function handleEnter() {
    if (!searchIsCurrent) return; // results still catching up with typing
    const exact = exactOcNumber(searchQuery);
    const target =
      (exact && rows.find((r) => r.oc_number === exact)) || (rows.length === 1 ? rows[0] : null);
    logSearch();
    if (target) {
      navigate({
        to: "/dashboard/circulars/$ocNumber",
        params: { ocNumber: circularSlug(family.keyFor(target)) },
        state: { circularSource: "search" },
      });
    }
  }

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const { fetchNextPage, isFetchingNextPage } = db;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || !hasMore) return;
        if (isKeywordSearch) setVisibleCount((c) => c + SEARCH_RENDER_CHUNK);
        else if (!isFetchingNextPage) fetchNextPage();
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, isKeywordSearch, isFetchingNextPage, fetchNextPage]);

  function handleYearSelect(year: number | null) {
    analytics.circularYearFilterChanged(year);
    setSelectedYear(year);
  }

  return (
    <div className="space-y-5">
      <div>
        <CardLabel>NPCI · Official circulars</CardLabel>
        <div className="mt-1 flex items-center justify-between gap-3">
          <h1 className="font-serif text-3xl lg:text-4xl">Circulars</h1>
          <SubscribeCard variant="compact" />
        </div>
        <p className="mt-2 text-sm text-muted-foreground max-w-2xl">
          Every official NPCI UPI circular, as published on{" "}
          <a
            href="https://www.npci.org.in/circulars/upi"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            npci.org.in/circulars/upi
          </a>
          .
        </p>
      </div>

      <CircularSearchBox
        value={rawSearch}
        onChange={setRawSearch}
        onFocus={() => setSearchIntent(true)}
        onEnter={handleEnter}
        suggestions={suggestions}
        latest={latest}
        trending={TRENDING_CIRCULAR}
        onOpenSuggestion={searchQuery ? logSearch : undefined}
        onPickTopic={(t) => setTopic(t, "search_panel")}
      />

      <div className="space-y-2">
        <CircularTopicPills selected={topic} onSelect={(t) => setTopic(t, "chips")} />
        <CircularYearPills years={years} selected={selectedYear} onSelect={handleYearSelect} />
      </div>

      <BentoCard className="!p-0 overflow-hidden">
        {isPending && rows.length === 0 ? (
          <div className="flex items-center justify-center h-64 text-muted-foreground font-mono text-xs uppercase tracking-widest">
            {isKeywordSearch ? "Loading search…" : "Loading…"}
          </div>
        ) : isError ? (
          <div className="p-8">
            <h3 className="font-serif text-2xl">
              {isKeywordSearch ? "Couldn’t search circulars" : "Couldn’t load circulars"}
            </h3>
            <p className="mt-2 text-sm text-muted-foreground font-mono">{errorMessage}</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8">
            <h3 className="font-serif text-2xl">No circulars found</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              Try a different OC number, keyword, topic or year filter.
            </p>
          </div>
        ) : (
          <div className="p-3">
            {visibleRows.map((row) => (
              <CircularListItem
                key={row.id}
                row={row}
                family={family}
                highlightTerm={isKeywordSearch ? searchQuery.term : undefined}
                source={searchQuery ? "search" : "list"}
                onOpen={searchQuery ? logSearch : undefined}
              />
            ))}
          </div>
        )}
      </BentoCard>

      <div ref={sentinelRef} className="h-10 flex items-center justify-center">
        {!isKeywordSearch && isFetchingNextPage && (
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Loading more…
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Badge className="text-[10px]">New</Badge>
        <span>
          — added to this dashboard within the last {NEW_WINDOW_DAYS} days. Circulars are fetched
          automatically from npci.org.in every two days.
        </span>
      </div>
    </div>
  );
}
