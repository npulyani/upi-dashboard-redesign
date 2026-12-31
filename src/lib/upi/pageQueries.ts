import type { QueryClient } from "@tanstack/react-query";
import {
  circularFamilyIndexQuery,
  circularMetaIndexQuery,
  circularQuery,
  circularsInfiniteQuery,
  circularYearsQuery,
  latestCircularsQuery,
  newCircularsCountQuery,
} from "./circularsQueryOptions";
import { buildAvailableMonths, getPreviousMonth } from "./queries";
import {
  allMonthsQuery,
  eventsQuery,
  latestMonthQuery,
  mccDataQuery,
  monthDataQuery,
  p2pmQuery,
  populationsQuery,
  statewiseQuery,
} from "./queryOptions";
import { circularKeyFromSlug } from "./slugs";

/**
 * Load everything a page's first render needs into the cache.
 *
 * Used by scripts/prerender.mjs to render real content, and by main.tsx to have
 * the same data ready before React replaces that content. The pre-render fails if
 * a page uses a query missing from here, so the two can't drift apart.
 *
 * Never rejects: a failed query stays in the cache as an error, and the page
 * shows its usual empty or loading state.
 */
export async function loadPageQueries(qc: QueryClient, pathname: string): Promise<void> {
  const path = pathname.replace(/\/+$/, "") || "/";
  const circularSlug = path.match(/^\/dashboard\/circulars\/([^/]+)$/)?.[1];

  // On every page: the month controls and the nav badge.
  const latest = qc.prefetchQuery(latestMonthQuery());
  const jobs: Promise<void>[] = [latest, qc.prefetchQuery(newCircularsCountQuery())];

  if (circularSlug) {
    const key = circularKeyFromSlug(circularSlug);
    if (key) jobs.push(qc.prefetchQuery(circularQuery(key)));
    jobs.push(
      qc.prefetchQuery(circularFamilyIndexQuery()),
      qc.prefetchQuery(circularMetaIndexQuery()),
    );
  } else if (path === "/dashboard/circulars") {
    jobs.push(
      qc.prefetchQuery(circularYearsQuery()),
      qc.prefetchQuery(circularFamilyIndexQuery()),
      qc.prefetchQuery(circularMetaIndexQuery()),
      qc.prefetchInfiniteQuery(circularsInfiniteQuery(null, null)),
    );
  } else if (path === "/dashboard/spending") {
    jobs.push(qc.prefetchQuery(mccDataQuery()), qc.prefetchQuery(p2pmQuery()));
  } else {
    jobs.push(qc.prefetchQuery(allMonthsQuery()));
    const isHome = path === "/" || path === "/dashboard";
    const isApp = path.startsWith("/dashboard/app/");
    if (isHome) {
      jobs.push(
        qc.prefetchQuery(latestCircularsQuery(3)),
        qc.prefetchInfiniteQuery(circularsInfiniteQuery(null, null)),
        qc.prefetchQuery(p2pmQuery()),
        qc.prefetchQuery(mccDataQuery()),
        qc.prefetchQuery(populationsQuery()),
      );
    }
    if (isHome || isApp) jobs.push(qc.prefetchQuery(eventsQuery()));
    if (isHome || isApp || path === "/dashboard/data") {
      jobs.push(latest.then(() => loadMonth(qc, { previous: !isApp, states: isHome })));
    }
  }

  await Promise.all(jobs);
}

/** The newest month's own queries, which can't start until that month is known. */
async function loadMonth(qc: QueryClient, opts: { previous: boolean; states: boolean }) {
  const latest = qc.getQueryData(latestMonthQuery().queryKey);
  if (!latest) return;
  const months = buildAvailableMonths(latest);
  const { year, month } = months[months.length - 1];
  const prev = opts.previous ? getPreviousMonth(months, year, month) : null;
  await Promise.all([
    qc.prefetchQuery(monthDataQuery(year, month)),
    prev && qc.prefetchQuery(monthDataQuery(prev.year, prev.month)),
    opts.states && qc.prefetchQuery(statewiseQuery(year, month)),
  ]);
}
