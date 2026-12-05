// Clean URL slugs for app and circular detail pages.
//
//   /dashboard/app/airtel-payments-bank   (was /dashboard/app/Airtel%2520Payments%2520Bank)
//   /dashboard/circulars/oc-163            (was /dashboard/circulars/OC%2520163)
//
// The old URLs were double-encoded: links passed encodeURIComponent(name) as a
// route param and TanStack Router encodes params again. Links now pass the
// slug as-is; the detail routes call canonical*Slug() on whatever param they
// receive (slug, raw name, or once/twice-encoded name) and redirect when it
// isn't already the canonical slug.

/** Production origin, for <link rel="canonical"> (see CNAME). */
export const SITE_ORIGIN = "https://upidashboard.com";

/** Decode repeatedly until stable — legacy params may be encoded 0, 1 or 2 times. */
export function fullyDecode(s: string): string {
  let cur = s;
  for (let i = 0; i < 4; i++) {
    let next: string;
    try {
      next = decodeURIComponent(cur);
    } catch {
      return cur; // stray "%" — treat the rest as literal text
    }
    if (next === cur) return cur;
    cur = next;
  }
  return cur;
}

/** "J&K Bank" → "j-and-k-bank", "super.money" → "super-money", "Scapia #" → "scapia". */
export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// ── Apps ─────────────────────────────────────────────────────────────────────

export function appSlug(appName: string): string {
  return slugify(appName);
}

/** Canonical slug for any app route param (slug, raw name, or legacy-encoded name). */
export function canonicalAppSlug(param: string): string {
  return slugify(fullyDecode(param));
}

/** slug → canonical app name, built from every app in the loaded history. */
export function buildAppSlugIndex(appNames: Iterable<string>): Map<string, string> {
  const index = new Map<string, string>();
  for (const name of appNames) {
    const slug = appSlug(name);
    const existing = index.get(slug);
    if (existing && existing !== name && import.meta.env?.DEV) {
      console.warn(`[slugs] "${name}" and "${existing}" share the slug "${slug}"`);
    }
    if (!existing) index.set(slug, name);
  }
  return index;
}

// ── Circulars ────────────────────────────────────────────────────────────────

// Same separator class as classifySearch / scripts/parseOc.mjs, so legacy
// params like "OC 163", "OC-163" or "oc-163" all resolve.
const OC_PARAM_RE = /^(?:oc[\s.\-/]*(?:no\.?)?[\s.\-/]*)(\d{1,4})[\s-]?([a-z])?$/i;
const ID_KEY_RE = /^id-(\d+)$/i;

/**
 * Route key ("OC 163", "OC 100A", or the synthetic "id-123" for rows with no
 * OC reference — see circularRouteKey) → URL slug ("oc-163", "oc-100a", "id-123").
 */
export function circularSlug(routeKey: string): string {
  const id = routeKey.match(ID_KEY_RE);
  if (id) return `id-${id[1]}`;
  const m = routeKey.trim().match(OC_PARAM_RE);
  if (m) return `oc-${m[1]}${m[2] ? m[2].toLowerCase() : ""}`;
  return slugify(routeKey);
}

/** Canonical slug for any circular route param, or null if it isn't a circular reference. */
export function canonicalCircularSlug(param: string): string | null {
  const decoded = fullyDecode(param).trim();
  if (ID_KEY_RE.test(decoded) || OC_PARAM_RE.test(decoded)) return circularSlug(decoded);
  return null;
}

/** URL slug → the DB lookup key used by circularQuery ("oc-100a" → "OC 100A"). */
export function circularKeyFromSlug(slug: string): string | null {
  const id = slug.match(ID_KEY_RE);
  if (id) return `id-${id[1]}`;
  const m = slug.match(OC_PARAM_RE);
  if (m) return `OC ${m[1]}${m[2] ? m[2].toUpperCase() : ""}`;
  return null;
}
