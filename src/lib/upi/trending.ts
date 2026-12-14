/**
 * "Trending this week" circular, shown as a chip in the homepage Latest
 * circulars module. Set it by hand to an OC number exactly as stored
 * (e.g. "OC 163"); null hides the chip.
 *
 * Configured rather than computed: as of Dec 2026, circular_opened traffic is
 * too thin for a 7-day ranking to mean anything (no circular had more than
 * two opens in a week). Revisit computing it from PostHog once it isn't.
 */
export const TRENDING_CIRCULAR: string | null = null;
