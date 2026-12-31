// Server-side entry for scripts/prerender.mjs. Never part of the browser bundle.
import { renderToString } from "react-dom/server";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { createQueryClient, getRouter } from "@/router";
import { appSlug, circularSlug, SITE_ORIGIN } from "@/lib/upi/slugs";
import { circularFamilyIndexQuery, circularMetaIndexQuery } from "@/lib/upi/circularsQueryOptions";
import { buildCircularFamily } from "@/lib/upi/hooks";
import { loadPageQueries } from "@/lib/upi/pageQueries";
import { allMonthsQuery } from "@/lib/upi/queryOptions";

export { createQueryClient, SITE_ORIGIN };

/** Apps with less history than this get a page but stay out of the sitemap. */
const MIN_MONTHS_FOR_SITEMAP = 6;

export interface PageSpec {
  path: string;
  inSitemap: boolean;
}

// Queries that can be empty without anything being wrong: populations are
// optional, and NPCI publishes state data later than the headline month.
const MAY_BE_EMPTY = new Set(["populations", "statewise"]);

/** Every page to render. Throws if the data behind the list can't be loaded. */
export async function listPages(qc: QueryClient): Promise<PageSpec[]> {
  const [months, family, meta] = await Promise.all([
    qc.fetchQuery(allMonthsQuery()),
    qc.fetchQuery(circularFamilyIndexQuery()),
    qc.fetchQuery(circularMetaIndexQuery()),
  ]);

  const monthsByApp = new Map<string, number>();
  for (const bucket of months) {
    for (const slug of new Set(bucket.rows.map((r) => appSlug(r.app_name)))) {
      monthsByApp.set(slug, (monthsByApp.get(slug) ?? 0) + 1);
    }
  }

  const { byOcNumber, keyFor } = buildCircularFamily(family);
  const metaById = new Map(meta.map((m) => [m.id, m]));
  const circulars = meta.filter((m) => {
    const owner = m.oc_number ? byOcNumber.get(m.oc_number) : undefined;
    if (!owner || owner.id === m.id) return true;
    // Shares its number with an earlier row. A different circular gets its own
    // page; the same one ingested twice doesn't.
    const original = metaById.get(owner.id);
    return m.doc_reference !== original?.doc_reference || m.doc_date !== original?.doc_date;
  });

  return [
    { path: "/", inSitemap: true },
    // Same content as "/", which is its canonical URL.
    { path: "/dashboard", inSitemap: false },
    ...["data", "year", "spending", "milestones", "circulars"].map((p) => ({
      path: `/dashboard/${p}`,
      inSitemap: true,
    })),
    ...[...monthsByApp].map(([slug, count]) => ({
      path: `/dashboard/app/${slug}`,
      inSitemap: count >= MIN_MONTHS_FOR_SITEMAP,
    })),
    ...circulars.map((m) => ({
      path: `/dashboard/circulars/${circularSlug(keyFor(m))}`,
      // No category means no summary: mostly scans whose text couldn't be read.
      inSitemap: m.category !== null,
    })),
  ];
}

type Tag = { tag: "title" | "meta" | "link"; attrs: Record<string, string>; text?: string };

/** Same merge the router does in the browser: the deepest route wins per tag. */
function collectHead(matches: Array<{ meta?: unknown[]; links?: unknown[] }>): Tag[] {
  const tags = new Map<string, Tag>();
  for (const match of matches) {
    for (const m of (match.meta ?? []) as Array<Record<string, string> | undefined>) {
      if (!m) continue;
      if (m.title) tags.set("title", { tag: "title", attrs: {}, text: m.title });
      const id = m.property ?? m.name;
      // charset and viewport are already in index.html.
      if (id && id !== "viewport") tags.set(id, { tag: "meta", attrs: m });
    }
    for (const l of (match.links ?? []) as Array<Record<string, string> | undefined>) {
      // Stylesheets and preconnects are already in index.html.
      if (l && ["canonical", "icon", "apple-touch-icon"].includes(l.rel)) {
        tags.set(l.rel, { tag: "link", attrs: l });
      }
    }
  }
  return [...tags.values()];
}

// React writes hoisted <title>/<meta>/<link> tags ahead of the page's own markup.
const HOISTED_TAGS = /^(?:<title[^>]*>[^<]*<\/title>|<(?:meta|link)\b[^>]*>)+/;

export async function renderPage(qc: QueryClient, path: string) {
  await loadPageQueries(qc, path);

  const router = getRouter(qc);
  router.update({
    ...router.options,
    history: createMemoryHistory({ initialEntries: [path === "/" ? "/dashboard" : path] }),
  });
  await router.load();

  const known = new Set(qc.getQueryCache().getAll());
  const html = renderToString(<RouterProvider router={router} />).replace(HOISTED_TAGS, "");

  // Anything the render asked for that wasn't loaded up front is a gap in
  // pageQueries.ts, which would also show up as a loading state in the browser.
  const problems: string[] = [];
  for (const q of qc.getQueryCache().getAll()) {
    const key = JSON.stringify(q.queryKey);
    if (q.state.status === "error") problems.push(`query failed: ${key}`);
    // Several fetchers return [] on error instead of throwing.
    const data = q.state.data;
    if (Array.isArray(data) && !data.length && !MAY_BE_EMPTY.has(String(q.queryKey[1]))) {
      problems.push(`query returned nothing: ${key}`);
    }
    const enabled = (q.options as { enabled?: unknown }).enabled !== false;
    if (!known.has(q) && enabled) problems.push(`query missing from pageQueries.ts: ${key}`);
  }

  return { html, head: collectHead(router.state.matches), problems };
}
