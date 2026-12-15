import { useMemo, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { BentoCard, CardLabel } from "@/components/upi/BentoCard";
import { useCircularMetaIndex } from "@/lib/upi/hooks";
import { circularRouteKey, type CircularMeta } from "@/lib/upi/circularsQueryOptions";
import { circularDisplayName } from "@/lib/upi/circularText";
import { normalizeOcRef, topicForCategory } from "@/lib/upi/circularTopics";
import { circularSlug } from "@/lib/upi/slugs";
import { analytics } from "@/lib/analytics";

const SAME_TOPIC_LIMIT = 3;

function shortDate(d: string | null): string {
  if (!d) return "";
  return new Date(d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** "OC 100B" → [100, "B"] for series ordering (100, 100A, 100B). */
function ocOrder(oc: string | null): [number, string] {
  const m = oc?.match(/(\d+)\s*([A-Z]?)$/i);
  return m ? [Number(m[1]), m[2].toUpperCase()] : [Number.MAX_SAFE_INTEGER, ""];
}

/**
 * "Related circulars" on a circular page, in three groups:
 * - Same series: the base circular and its addenda (100 / 100A / 100B).
 * - Referenced by: circulars whose smart summary lists this one in `references`.
 * - Same topic: the newest few sharing this circular's topic.
 * Hidden when all three are empty.
 */
export function RelatedCirculars({ routeKey }: { routeKey: string }) {
  const meta = useCircularMetaIndex();

  const groups = useMemo(() => {
    const me = routeKey.startsWith("id-")
      ? meta.find((m) => `id-${m.id}` === routeKey)
      : meta.find((m) => m.oc_number === routeKey);
    if (!me) return null;
    const seen = new Set<number>([me.id]);
    const take = (rows: CircularMeta[]) => {
      const out = rows.filter((r) => !seen.has(r.id));
      out.forEach((r) => seen.add(r.id));
      return out;
    };

    const base = me.oc_base ?? me.oc_number;
    const series = take(base ? meta.filter((m) => (m.oc_base ?? m.oc_number) === base) : []).sort(
      (a, b) => {
        const [na, sa] = ocOrder(a.oc_number);
        const [nb, sb] = ocOrder(b.oc_number);
        return na - nb || sa.localeCompare(sb);
      },
    );

    const referencedBy = take(
      me.oc_number
        ? meta.filter((m) => (m.refs ?? []).some((r) => normalizeOcRef(r) === me.oc_number))
        : [],
    );

    const topic = topicForCategory(me.category);
    // meta is newest-first, so this is the newest few on the same topic.
    const sameTopic = topic
      ? take(meta.filter((m) => topicForCategory(m.category)?.id === topic.id)).slice(
          0,
          SAME_TOPIC_LIMIT,
        )
      : [];

    return { series, referencedBy, sameTopic, topic };
  }, [meta, routeKey]);

  if (!groups) return null;
  const { series, referencedBy, sameTopic, topic } = groups;
  if (!series.length && !referencedBy.length && !sameTopic.length) return null;

  return (
    <BentoCard>
      <CardLabel>Related circulars</CardLabel>
      <div className="mt-3 grid gap-6 md:grid-cols-3">
        <Group title="Same series" rows={series} empty="No addenda or parent circular." />
        <Group
          title="Referenced by"
          rows={referencedBy}
          empty="No later circular references this one."
        />
        <Group
          title={topic ? `Same topic · ${topic.label}` : "Same topic"}
          rows={sameTopic}
          empty="No other circulars on this topic."
          footer={
            topic && (
              <Link
                to="/dashboard/circulars"
                search={{ topic: topic.id }}
                onClick={() => analytics.circularTopicFilterChanged(topic.id, "circular_page")}
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium hover:underline underline-offset-2"
              >
                All {topic.label.toLowerCase()} circulars{" "}
                <ArrowRight className="size-3" aria-hidden />
              </Link>
            )
          }
        />
      </div>
    </BentoCard>
  );
}

function Group({
  title,
  rows,
  empty,
  footer,
}: {
  title: string;
  rows: CircularMeta[];
  empty: string;
  footer?: ReactNode;
}) {
  return (
    <section>
      <h3 className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-1.5 -mx-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                to="/dashboard/circulars/$ocNumber"
                params={{ ocNumber: circularSlug(circularRouteKey(r)) }}
                state={{ circularSource: "related" }}
                className="block px-2 py-2 rounded-xl hover:bg-foreground/[0.04] transition-colors"
              >
                <span className="flex items-center gap-2 font-mono text-xs">
                  <span className="text-primary">{r.oc_number ?? "NPCI notice"}</span>
                  <span className="text-muted-foreground">{shortDate(r.doc_date)}</span>
                </span>
                <span className="mt-0.5 text-sm leading-snug line-clamp-2">
                  {circularDisplayName({ ...r, content_text: null })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {footer}
    </section>
  );
}
