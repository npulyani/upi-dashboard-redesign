import { Link } from "@tanstack/react-router";
import { ArrowRight, TrendingUp } from "lucide-react";
import { BentoCard, CardLabel } from "@/components/upi/BentoCard";
import { Badge } from "@/components/ui/badge";
import { useLatestCirculars } from "@/lib/upi/hooks";
import { circularRouteKey } from "@/lib/upi/circularsQueryOptions";
import { circularDisplayName, isNewCircular } from "@/lib/upi/circularText";
import { circularSlug } from "@/lib/upi/slugs";
import { TRENDING_CIRCULAR } from "@/lib/upi/trending";

function shortDate(docDate: string | null): string {
  if (!docDate) return "";
  return new Date(docDate).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Homepage module: the three newest NPCI circulars (OC number, date, title,
 * one-line summary), plus an optional configured "Trending" chip. Opens
 * report circular_opened with source "home_module" / "trending".
 */
export function LatestCirculars({ className = "" }: { className?: string }) {
  const { rows, isPending } = useLatestCirculars(3);

  return (
    <BentoCard className={`flex flex-col !p-6 ${className}`} delay={40}>
      <div className="flex items-center justify-between gap-3">
        <CardLabel>Latest circulars</CardLabel>
        {TRENDING_CIRCULAR && (
          <Link
            to="/dashboard/circulars/$ocNumber"
            params={{ ocNumber: circularSlug(TRENDING_CIRCULAR) }}
            state={{ circularSource: "trending" }}
            className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-1 text-[11px] font-medium hover:bg-primary/15 transition-colors"
          >
            <TrendingUp className="size-3" aria-hidden />
            Trending: {TRENDING_CIRCULAR}
          </Link>
        )}
      </div>

      <ul className="mt-3 flex-1 divide-y divide-foreground/[0.06]">
        {isPending &&
          [0, 1, 2].map((i) => (
            <li key={i} className="py-3">
              <div className="h-3 w-24 rounded bg-foreground/[0.06]" />
              <div className="mt-2 h-4 w-full rounded bg-foreground/[0.06]" />
            </li>
          ))}
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              to="/dashboard/circulars/$ocNumber"
              params={{ ocNumber: circularSlug(circularRouteKey(row)) }}
              state={{ circularSource: "home_module" }}
              className="block py-3 -mx-2 px-2 rounded-xl hover:bg-foreground/[0.04] transition-colors"
            >
              <span className="flex items-center gap-2 font-mono text-xs">
                <span className="text-primary">{row.oc_number ?? "NPCI notice"}</span>
                <span className="text-muted-foreground">{shortDate(row.doc_date)}</span>
                {isNewCircular(row.created_at) && <Badge className="text-[10px]">New</Badge>}
              </span>
              <span className="mt-1 block text-sm font-medium leading-snug line-clamp-2">
                {circularDisplayName(row)}
              </span>
              {row.tldr && (
                <span className="mt-0.5 block text-xs text-muted-foreground line-clamp-1">
                  {row.tldr}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>

      <Link
        to="/dashboard/circulars"
        className="mt-2 inline-flex items-center gap-1 text-sm font-medium underline-offset-2 hover:underline self-start"
      >
        All circulars <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </BentoCard>
  );
}
