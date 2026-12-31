import { useEffect, useMemo } from "react";
import { canonicalCircularSlug, circularKeyFromSlug, circularSlug } from "@/lib/upi/slugs";
import { createFileRoute, Link, redirect, useLocation, useRouter } from "@tanstack/react-router";
import { ArrowLeft, CornerDownRight, FileText } from "lucide-react";
import { BentoCard, CardLabel } from "@/components/upi/BentoCard";
import { CircularTextView } from "@/components/upi/circulars/CircularTextView";
import { SmartSummaryCard } from "@/components/upi/circulars/SmartSummaryCard";
import { RelatedCirculars } from "@/components/upi/circulars/RelatedCirculars";
import { topicForCategory } from "@/lib/upi/circularTopics";
import { clip, pageHead } from "@/lib/seo";
import { circularQuery } from "@/lib/upi/circularsQueryOptions";
import { useCircular, useCircularFamily } from "@/lib/upi/hooks";
import { circularDisplayName } from "@/lib/upi/circularText";
import { supabase } from "@/lib/supabase";
import { analytics } from "@/lib/analytics";

export const Route = createFileRoute("/dashboard/circulars/$ocNumber")({
  // Legacy URLs (/dashboard/circulars/OC%2520163, /OC%20163, /OC-163) →
  // /dashboard/circulars/oc-163. A real 301 on the SSR build; on the GitHub
  // Pages static build it's a client-side replace (Pages can't send 301s).
  beforeLoad: ({ params }) => {
    const canonical = canonicalCircularSlug(params.ocNumber);
    if (canonical && canonical !== params.ocNumber) {
      throw redirect({
        to: "/dashboard/circulars/$ocNumber",
        params: { ocNumber: canonical },
        replace: true,
        statusCode: 301,
      });
    }
  },
  // Subject and summary for the page head, once the circular is cached; never
  // block navigation on it (CircularDetailPage re-runs this when it arrives).
  loader: ({ params, context }) => {
    const key = circularKeyFromSlug(params.ocNumber);
    const c = key ? context.queryClient.getQueryData(circularQuery(key).queryKey) : null;
    return {
      circular: c
        ? { oc: c.oc_number, name: circularDisplayName(c), tldr: c.summary?.tldr ?? null }
        : null,
    };
  },
  head: ({ params, loaderData }) => {
    const c = loaderData?.circular;
    const key = circularKeyFromSlug(params.ocNumber);
    const label = c?.oc ?? (key?.startsWith("OC") ? key : null);
    const subject = c ? clip(c.name, 90) : null;
    return pageHead({
      title: `${[label, subject].filter(Boolean).join(": ") || "Circular"} | NPCI UPI Circular`,
      description: clip(
        c?.tldr ??
          `${label ?? "NPCI circular"}${c ? `: ${c.name}` : ""}. Read the full text, summary and original PDF of this NPCI UPI circular.`,
        200,
      ),
      path: `/dashboard/circulars/${params.ocNumber}`,
    });
  },
  component: CircularDetailPage,
});

function formatDocDate(docDate: string | null): string {
  if (!docDate) return "Date unknown";
  return new Date(docDate).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function CircularDetailPage() {
  const { ocNumber } = Route.useParams();
  // "oc-163" → "OC 163": the DB key, and the same oc_number value
  // circular_opened has always carried.
  const decoded = circularKeyFromSlug(ocNumber) ?? "";
  const { circular, isPending: loading } = useCircular(decoded);
  // A disabled query (unparseable slug) stays "pending" forever.
  const isPending = !!decoded && loading;
  const family = useCircularFamily();

  // On a cold load the page head was built before the circular arrived.
  const router = useRouter();
  const headReady = Route.useLoaderData({ select: (d) => !!d.circular });
  useEffect(() => {
    if (circular && !headReady) {
      void router.invalidate({ filter: (m) => m.routeId === Route.id });
    }
  }, [circular, headReady, router]);

  const source = useLocation({ select: (l) => l.state.circularSource });

  useEffect(() => {
    if (decoded) analytics.circularOpened(decoded, source);
    // Fire once per circular, not again if history state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decoded]);

  // Prefer the circular's original NPCI URL; the storage mirror is a fallback
  // for the few rows whose source link has rotted.
  const pdfUrl = useMemo(() => {
    if (circular?.source_url) return circular.source_url;
    if (!circular?.storage_path) return null;
    return supabase.storage.from("circulars").getPublicUrl(circular.storage_path).data.publicUrl;
  }, [circular]);

  if (isPending) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground font-mono text-xs uppercase tracking-widest">
        Loading…
      </div>
    );
  }

  if (!circular) {
    return (
      <div className="space-y-5">
        <BackLink />
        <BentoCard>
          <CardLabel>Circulars</CardLabel>
          <h3 className="font-serif text-2xl mt-1">Circular not found</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            We couldn&apos;t find a circular with reference &quot;{decoded || ocNumber}&quot;.
          </p>
        </BentoCard>
      </div>
    );
  }

  const title = circularDisplayName(circular);
  const topic = topicForCategory(circular.summary?.category);
  const hasContent = circular.ocr_status === "done" && !!circular.content_text;

  // Cross-reference, both directions — every circular (including addenda) is
  // its own top-level list entry now, so this is the only place the
  // parent/addenda relationship still shows.
  const isAddendum = !!circular.oc_base && circular.oc_number !== circular.oc_base;
  const parent = isAddendum ? family.byOcNumber.get(circular.oc_base!) : undefined;
  const addenda = circular.oc_number ? family.addendaByBase.get(circular.oc_number) : undefined;

  return (
    <div className="space-y-5">
      <BackLink />

      <BentoCard>
        <CardLabel>{circular.oc_number ?? circular.file_name}</CardLabel>
        <h1 className="font-serif text-2xl sm:text-3xl lg:text-4xl mt-1">{title}</h1>
        <p className="mt-2 font-mono text-xs text-muted-foreground">
          {formatDocDate(circular.doc_date)}
          {circular.doc_reference ? ` · Ref ${circular.doc_reference}` : ""}
        </p>
        {topic && (
          <Link
            to="/dashboard/circulars"
            search={{ topic: topic.id }}
            onClick={() => analytics.circularTopicFilterChanged(topic.id, "circular_page")}
            className="mt-3 inline-flex items-center rounded-full bg-primary/10 text-primary px-3 py-1 text-xs font-medium hover:bg-primary/15 transition-colors"
          >
            {topic.label}
          </Link>
        )}
        {isAddendum && (
          <Link
            to="/dashboard/circulars/$ocNumber"
            params={{ ocNumber: circularSlug(circular.oc_base!) }}
            state={{ circularSource: "related" }}
            className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <CornerDownRight className="size-3.5" /> Addendum to {circular.oc_base}
            {parent?.oc_name ? ` — ${parent.oc_name}` : ""}
          </Link>
        )}
        {addenda && addenda.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <CornerDownRight className="size-3.5 flex-shrink-0" />
            <span>
              {addenda.length} addend{addenda.length === 1 ? "um" : "a"}:
            </span>
            {addenda.map((a) => (
              <Link
                key={a.oc_number}
                to="/dashboard/circulars/$ocNumber"
                params={{ ocNumber: circularSlug(a.oc_number) }}
                state={{ circularSource: "related" }}
                className="underline underline-offset-2 hover:text-foreground transition-colors"
              >
                {a.oc_number}
              </Link>
            ))}
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {pdfUrl && (
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => analytics.circularPdfViewed(decoded)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-foreground text-background text-xs font-medium hover:opacity-90 transition-opacity"
            >
              <FileText className="size-3.5" /> View original PDF
            </a>
          )}
        </div>
      </BentoCard>

      <SmartSummaryCard circular={circular} />

      <RelatedCirculars circularId={circular.id} />

      <BentoCard>
        <CardLabel>Circular text</CardLabel>
        {hasContent ? (
          <div className="mt-3">
            <CircularTextView text={circular.content_text!} />
          </div>
        ) : (
          <div className="mt-3">
            <h3 className="font-serif text-xl">Full text isn&apos;t available</h3>
            <p className="mt-2 text-sm text-muted-foreground max-w-prose">
              We couldn&apos;t extract text for this circular
              {circular.ocr_status === "failed" ? " (text extraction failed)" : ""}. View the
              original PDF above instead.
            </p>
          </div>
        )}
      </BentoCard>
    </div>
  );
}

function BackLink() {
  return (
    <Link
      to="/dashboard/circulars"
      className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors"
    >
      <ArrowLeft className="size-3.5" /> Back to circulars
    </Link>
  );
}
