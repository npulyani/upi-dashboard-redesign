/**
 * A short, fixed list of circular topics for filtering, mapped from the smart
 * summary's `category` (summary->>category). Deliberately limited: the
 * smaller buckets (onboarding, international, other) aren't offered as
 * filters — those circulars still show under "All topics".
 *
 * Pure module (no Supabase import) so the circulars list, the detail page and
 * the check script can share it.
 */
export const CIRCULAR_TOPICS = [
  { id: "technical", label: "Technical & API", categories: ["technical/API"] },
  { id: "new-features", label: "New features", categories: ["product-launch"] },
  { id: "merchants", label: "Merchants", categories: ["merchant/P2M"] },
  { id: "compliance", label: "Compliance & penalties", categories: ["compliance/penalty"] },
  { id: "limits", label: "Limits", categories: ["limits"] },
  { id: "fraud", label: "Fraud & security", categories: ["security/fraud"] },
  { id: "autopay", label: "AutoPay & mandates", categories: ["mandates/autopay"] },
] as const;

export type CircularTopic = (typeof CIRCULAR_TOPICS)[number];
export type CircularTopicId = CircularTopic["id"];

const BY_ID = new Map<string, CircularTopic>(CIRCULAR_TOPICS.map((t) => [t.id, t]));
const BY_CATEGORY = new Map<string, CircularTopic>(
  CIRCULAR_TOPICS.flatMap((t) => t.categories.map((c) => [c, t] as const)),
);

export function topicById(id: string | null | undefined): CircularTopic | null {
  return (id && BY_ID.get(id)) || null;
}

/** The filter topic a summary category belongs to, or null if it has none. */
export function topicForCategory(category: string | null | undefined): CircularTopic | null {
  return (category && BY_CATEGORY.get(category)) || null;
}

/** "OC-149a" / "oc 149A" → "OC 149A", for matching summary references to oc_number. */
export function normalizeOcRef(ref: string | null | undefined): string | null {
  const m = ref?.trim().match(/^oc[\s-]*(\d+)\s*([a-z]?)$/i);
  return m ? `OC ${m[1]}${m[2].toUpperCase()}` : null;
}
