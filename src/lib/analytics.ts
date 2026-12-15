import type { PostHog } from "posthog-js";

/** Where a circular was opened from — sent as `source` on circular_opened. */
export type CircularSource =
  | "home_module"
  | "banner"
  | "trending"
  | "list"
  | "search"
  | "suggestion"
  | "related";

export type TopicFilterMethod = "chips" | "search_panel" | "circular_page";

export type HomeCard = "data" | "circulars" | "apps" | "year" | "spending";

export type AppNavMethod = "next" | "prev" | "leaderboard";

// Links into a circular pass their origin through router history state, so the
// detail page (which fires circular_opened on mount) can report it.
declare module "@tanstack/react-router" {
  interface HistoryState {
    circularSource?: CircularSource;
  }
}

// posthog-js is ~50KB gzip; load it dynamically so it stays out of the entry
// bundle and is skipped entirely when no key is configured.
let client: PostHog | null = null;

// Events fired while the dynamic import is in flight (e.g. the very first
// $pageview) are buffered and flushed once init completes.
let pending: Array<[string, Record<string, unknown> | undefined]> | null = [];

export async function initAnalytics() {
  if (typeof window === "undefined") return;
  if (!import.meta.env.VITE_POSTHOG_KEY) {
    pending = null;
    return;
  }
  const { default: posthog } = await import("posthog-js");
  posthog.init(import.meta.env.VITE_POSTHOG_KEY, {
    api_host: import.meta.env.VITE_POSTHOG_HOST ?? "https://us.i.posthog.com",
    capture_pageview: false,
    capture_pageleave: true,
    autocapture: false,
    person_profiles: "never",
    capture_performance: true,
  });
  client = posthog;
  for (const [event, props] of pending ?? []) client.capture(event, props);
  pending = null;
}

function capture(event: string, props?: Record<string, unknown>) {
  if (client) client.capture(event, props);
  else pending?.push([event, props]);
}

export const analytics = {
  pageView(path: string) {
    capture("$pageview", { path });
  },
  monthChanged(year: number, month: string, method: "scrubber" | "arrow_left" | "arrow_right") {
    capture("month_changed", { year, month, method });
  },
  metricToggled(metric: "volume" | "value") {
    capture("metric_toggled", { metric });
  },
  csvExported(year: number, month: string, rowCount: number) {
    capture("csv_exported", { year, month, row_count: rowCount });
  },
  appViewed(appName: string) {
    capture("app_viewed", { app_name: appName });
  },
  appNavigated(from: string, to: string, method: AppNavMethod) {
    capture("app_navigated", { from, to, method });
  },
  shareClicked(method: "clipboard" | "download", success: boolean) {
    capture("share_clicked", { method, success });
  },
  contextPageViewed() {
    capture("context_page_viewed", {});
  },
  circularsPageViewed() {
    capture("circulars_page_viewed", {});
  },
  circularSearchPerformed(
    queryType: "oc_number" | "keyword",
    query: string,
    extra: { results_count: number; normalized_query: string },
  ) {
    capture("circular_search_performed", { query_type: queryType, query, ...extra });
  },
  circularSearchNoResults(query: string) {
    capture("circular_search_no_results", { query });
  },
  homeCardClicked(card: HomeCard) {
    capture("home_card_clicked", { card });
  },
  circularYearFilterChanged(year: number | null) {
    capture("circular_year_filter_changed", { year: year ?? "all" });
  },
  circularTopicFilterChanged(topic: string | null, method: TopicFilterMethod) {
    capture("circular_topic_filter_changed", { topic: topic ?? "all", method });
  },
  circularOpened(ocNumber: string, source?: CircularSource) {
    capture("circular_opened", source ? { oc_number: ocNumber, source } : { oc_number: ocNumber });
  },
  circularPdfViewed(ocNumber: string) {
    capture("circular_pdf_viewed", { oc_number: ocNumber });
  },
  circularSummaryViewed(ocNumber: string) {
    capture("circular_summary_viewed", { oc_number: ocNumber });
  },
  circularReferenceClicked(ocNumber: string, referencedOc: string) {
    capture("circular_reference_clicked", { oc_number: ocNumber, referenced_oc: referencedOc });
  },
  circularSubscribeOpened() {
    capture("circular_subscribe_opened", {});
  },
  // No PII in the event — just whether the POST to /api/subscribe succeeded.
  circularSubscribeSubmitted(success: boolean) {
    capture("circular_subscribe_submitted", { success });
  },
  newCircularsBannerClicked(count: number) {
    capture("new_circulars_banner_clicked", { count });
  },
};
