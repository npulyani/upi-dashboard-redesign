import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Mail, X, ArrowRight } from "lucide-react";
import { useLatestCirculars, useNewCircularsCount } from "@/lib/upi/hooks";
import { circularRouteKey } from "@/lib/upi/circularsQueryOptions";
import { circularDisplayName, isNewCircular } from "@/lib/upi/circularText";
import { circularSlug } from "@/lib/upi/slugs";
import { analytics } from "@/lib/analytics";

/**
 * Inline homepage banner naming the newest circular added in the "New" window.
 * Dismiss is session-only — no persistence, reappears on refresh.
 */
export function NewCircularsBanner() {
  const count = useNewCircularsCount();
  // Shares the Latest circulars module's query (same key), so no extra fetch.
  const { rows } = useLatestCirculars(3);
  const [dismissed, setDismissed] = useState(false);

  if (count === 0 || dismissed) return null;

  const newest = rows.find((r) => isNewCircular(r.created_at));
  const more = newest ? count - 1 : count;

  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-card ring-1 ring-black/5 px-4 py-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <Mail className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />
        {newest ? (
          <p className="text-sm min-w-0 truncate">
            <span className="font-medium">New:</span>{" "}
            <Link
              to="/dashboard/circulars/$ocNumber"
              params={{ ocNumber: circularSlug(circularRouteKey(newest)) }}
              state={{ circularSource: "banner" }}
              onClick={() => analytics.newCircularsBannerClicked(count)}
              className="hover:underline underline-offset-2"
            >
              <span className="font-mono text-primary">{newest.oc_number ?? "NPCI notice"}</span>{" "}
              <span>— {circularDisplayName(newest)}</span>
            </Link>
          </p>
        ) : (
          <p className="text-sm">
            <span className="font-medium">
              {count} new circular{count === 1 ? "" : "s"}
            </span>
          </p>
        )}
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {more > 0 && (
          <Link
            to="/dashboard/circulars"
            className="text-sm font-medium underline-offset-2 hover:underline flex items-center gap-1 whitespace-nowrap"
            onClick={() => analytics.newCircularsBannerClicked(count)}
          >
            {newest ? `+${more} more` : "View"}
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        )}
        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => setDismissed(true)}
          className="size-6 flex items-center justify-center text-muted-foreground hover:text-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
