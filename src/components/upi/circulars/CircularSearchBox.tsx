import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Clock, Search, TrendingUp } from "lucide-react";
import { circularSlug } from "@/lib/upi/slugs";
import { CIRCULAR_TOPICS, type CircularTopicId } from "@/lib/upi/circularTopics";
import type { CircularSource } from "@/lib/analytics";

export interface SearchSuggestion {
  /** Route key: oc_number, or "id-<id>" for notices without one. */
  key: string;
  oc: string | null;
  title: string;
  date: string | null;
}

function shortDate(d: string | null): string {
  if (!d) return "";
  return new Date(d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * The circulars page's search box. While focused it opens a panel:
 * - empty query → Trending (if configured), Latest, and topic shortcuts;
 * - typed query → the top 5 matches (OC number, title, date).
 * Enter keeps its Phase 1 behaviour (open the exact OC match / only result).
 */
export function CircularSearchBox({
  value,
  onChange,
  onFocus,
  onEnter,
  suggestions,
  latest,
  trending,
  onOpenSuggestion,
  onPickTopic,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Fired on focus — used to prefetch the client-side search corpus. */
  onFocus?: () => void;
  /** Enter pressed — opens the exact OC match, or records the search. */
  onEnter?: () => void;
  /** Top matches for the typed query; null while results are catching up. */
  suggestions: SearchSuggestion[] | null;
  /** Newest circulars, for the empty-query panel. */
  latest: SearchSuggestion[];
  /** Configured trending OC number, or null. */
  trending: string | null;
  /** Fired before a suggestion link navigates (e.g. to flush search analytics). */
  onOpenSuggestion?: () => void;
  onPickTopic: (topic: CircularTopicId) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const hasQuery = value.trim().length > 0;

  // Close when focus or a pointer goes elsewhere on the page.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const item = (s: SearchSuggestion, source: CircularSource, icon?: ReactNode) => (
    <li key={`${source}-${s.key}`}>
      <Link
        to="/dashboard/circulars/$ocNumber"
        params={{ ocNumber: circularSlug(s.key) }}
        state={{ circularSource: source }}
        onClick={() => {
          onOpenSuggestion?.();
          setOpen(false);
        }}
        className="flex items-baseline gap-3 px-3 py-2 rounded-xl hover:bg-foreground/[0.05] focus:bg-foreground/[0.05] outline-none"
      >
        <span className="font-mono text-xs text-primary w-16 flex-shrink-0 inline-flex items-center gap-1">
          {icon}
          {s.oc ?? "Notice"}
        </span>
        <span className="flex-1 min-w-0 text-sm truncate">{s.title}</span>
        <span className="font-mono text-[11px] text-muted-foreground flex-shrink-0 hidden sm:inline">
          {shortDate(s.date)}
        </span>
      </Link>
    </li>
  );

  const showTyped = hasQuery && suggestions && suggestions.length > 0;
  const showEmpty = !hasQuery;

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <div className="flex items-center gap-3 bg-card rounded-3xl px-5 sm:px-7 py-4 sm:py-5 shadow-sm ring-1 ring-black/10 focus-within:ring-2 focus-within:ring-primary/50 transition-all">
        <Search className="size-5 sm:size-6 text-primary flex-shrink-0" aria-hidden />
        <input
          type="search"
          role="combobox"
          aria-expanded={open && (showTyped || showEmpty)}
          aria-controls="circular-search-panel"
          aria-label="Search circulars"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            onFocus?.();
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              setOpen(false);
              onEnter?.();
            }
          }}
          enterKeyHint="search"
          placeholder="Search 163, AutoPay, limits…"
          className="bg-transparent outline-none text-base sm:text-xl w-full placeholder:text-muted-foreground"
        />
      </div>

      {open && (showTyped || showEmpty) && (
        <div
          id="circular-search-panel"
          className="absolute z-30 left-0 right-0 mt-2 rounded-2xl bg-card shadow-lg ring-1 ring-black/10 p-2 max-h-[70vh] overflow-y-auto"
        >
          {showTyped && (
            <>
              <p className="px-3 pt-1 pb-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Top matches
              </p>
              <ul>{suggestions!.slice(0, 5).map((s) => item(s, "suggestion"))}</ul>
            </>
          )}
          {showEmpty && (
            <div className="space-y-3 py-1">
              {(trending || latest.length > 0) && (
                <div>
                  <p className="px-3 pt-1 pb-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    {trending ? "Trending & latest" : "Latest"}
                  </p>
                  <ul>
                    {trending &&
                      item(
                        latest.find((l) => l.oc === trending) ?? {
                          key: trending,
                          oc: trending,
                          title: "Trending this week",
                          date: null,
                        },
                        "trending",
                        <TrendingUp className="size-3" aria-hidden />,
                      )}
                    {latest
                      .filter((l) => l.oc !== trending)
                      .slice(0, 3)
                      .map((s) => item(s, "suggestion", <Clock className="size-3" aria-hidden />))}
                  </ul>
                </div>
              )}
              <div className="px-3 pb-1">
                <p className="pb-2 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Browse by topic
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {CIRCULAR_TOPICS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        onPickTopic(t.id);
                        setOpen(false);
                      }}
                      className="px-3 py-1.5 rounded-full text-xs font-medium bg-foreground/[0.05] hover:bg-foreground/[0.09] transition-colors"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      <p className="mt-2 px-1 text-xs text-muted-foreground hidden sm:block">
        Matches the circular name and full text, or jump straight to a reference like{" "}
        <span className="font-mono">193</span> or <span className="font-mono">OC 193A</span>.
      </p>
    </div>
  );
}
