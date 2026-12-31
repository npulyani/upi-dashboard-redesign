import type { QueryClient } from "@tanstack/react-query";
import { allMonthsQuery, type MonthBucket } from "@/lib/upi/queryOptions";
import { appSlug, SITE_ORIGIN } from "@/lib/upi/slugs";

export const SITE_NAME = "State of UPI";

const SHARE_IMAGE = `${SITE_ORIGIN}/og.png`;

/** Site-wide social tags; each page's pageHead() supplies the rest. */
export const SITE_META = [
  { property: "og:site_name", content: SITE_NAME },
  { property: "og:type", content: "website" },
  { property: "og:locale", content: "en_IN" },
  { property: "og:image", content: SHARE_IMAGE },
  { property: "og:image:width", content: "1200" },
  { property: "og:image:height", content: "630" },
  { property: "og:image:alt", content: "State of UPI: monthly UPI statistics for India" },
  { name: "twitter:card", content: "summary_large_image" },
];

/**
 * Title, description, canonical and social tags for one page. Use it on leaf
 * routes only: the router merges meta across nested routes but not canonical
 * links, so a layout route calling this would add a second canonical.
 */
export function pageHead({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  /** Canonical path, e.g. "/dashboard/data". */
  path: string;
}) {
  const url = `${SITE_ORIGIN}${path}`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

/** Cut at a word boundary, adding "…" when anything was dropped. */
export function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 0 ? space : undefined).replace(/[\s,;:.–-]+$/, "")}…`;
}

// Titles never name a month: they don't follow the month picker, so it would look
// wrong as soon as a visitor changed it. Descriptions may, as they aren't on the page.

export interface AppSnapshot {
  name: string;
  month: string;
  year: number;
  volumeMn: number;
  valueCr: number;
}

/** An app's most recent month of data, which for dropped apps isn't the latest month. */
export function appSnapshot(months: MonthBucket[] | undefined, slug: string): AppSnapshot | null {
  for (let i = (months?.length ?? 0) - 1; i >= 0; i--) {
    const bucket = months![i];
    const row = bucket.rows.find((r) => appSlug(r.app_name) === slug);
    if (row) {
      return {
        name: row.app_name,
        month: bucket.month,
        year: bucket.year,
        volumeMn: row.cit_volume_mn,
        valueCr: row.cit_value_cr,
      };
    }
  }
  return null;
}

/** Reads the cache only: a page's head must never hold up navigation. */
export const cachedAppSnapshot = (queryClient: QueryClient, slug: string) =>
  appSnapshot(queryClient.getQueryData(allMonthsQuery().queryKey), slug);

function formatCount(mn: number): string {
  if (mn >= 1000) return `${(mn / 1000).toFixed(2)} billion`;
  if (mn >= 1) return `${mn.toFixed(1)} million`;
  return Math.round(mn * 1e6).toLocaleString("en-IN");
}

function formatRupees(cr: number): string {
  if (cr >= 1e5) return `₹${(cr / 1e5).toFixed(2)} lakh crore`;
  return `₹${cr.toLocaleString("en-IN", { maximumFractionDigits: cr >= 100 ? 0 : 2 })} crore`;
}

export function appDescription(name: string, snap: AppSnapshot | null): string {
  if (!snap) {
    return `UPI transaction history for ${name}: monthly volume, value, rank, market share and growth, from NPCI data.`;
  }
  return `${name} processed ${formatCount(snap.volumeMn)} UPI transactions worth ${formatRupees(snap.valueCr)} in ${snap.month} ${snap.year}. See its monthly volume, value, rank and market share.`;
}
