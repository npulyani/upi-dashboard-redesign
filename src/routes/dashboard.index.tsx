import { useEffect, useMemo, useRef, useState } from "react";
import { appSlug } from "@/lib/upi/slugs";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useDashboard } from "@/components/upi/DashboardContext";
import { BentoCard, CardLabel } from "@/components/upi/BentoCard";
import { NewCircularsBanner } from "@/components/upi/NewCircularsBanner";
import { WhereToNext } from "@/components/upi/WhereToNext";
import { LatestCirculars } from "@/components/upi/circulars/LatestCirculars";
import { ComboLegend, ComboTrendChart } from "@/components/upi/ComboTrendChart";
import { fmtTicket, ticketRupees } from "@/lib/upi/chartMetric";
import { AppLogo } from "@/components/upi/AppLogo";
import { RankMovers } from "@/components/upi/RankMovers";
import { BiggestMovers } from "@/components/upi/BiggestMovers";
import { HoverTip, useHoverTip } from "@/components/upi/HoverTip";
import { appTipLines, signedPct } from "@/lib/upi/appTip";
import { PerCapitaInsights } from "@/components/upi/PerCapitaInsights";
import { StateMap } from "@/components/upi/StateMap";
import { TrajectoryCard } from "@/components/upi/trends/TrajectoryCard";
import { PremiumnessCard } from "@/components/upi/trends/PremiumnessCard";
import { TicketSizeCard } from "@/components/upi/trends/TicketSizeCard";
import { getPreviousMonth, formatNumber, formatIndianNumber } from "@/lib/upi/queries";
import {
  multiAppTrendFrom,
  useAllMonths,
  useAvailableMonths,
  useMccData,
  useMonthData,
  useP2PM,
  usePopulations,
  useSeasonalityMatrix,
  useStatewise,
  useUniqueApps,
} from "@/lib/upi/hooks";
import { calcPerCapita, calcSpendsPerCapita } from "@/lib/upi/population";
import { latestMccMonth, mccForMonth, pickMccMetric } from "@/lib/upi/mcc";
import { SeasonalityHeatmap } from "@/components/upi/SeasonalityHeatmap";
import { MapMetric } from "@/lib/upi/types";
import { latestMonthSuffix, pageHead } from "@/lib/seo";

export const Route = createFileRoute("/dashboard/")({
  loader: ({ context }) => ({ monthSuffix: latestMonthSuffix(context.queryClient) }),
  head: ({ loaderData }) =>
    pageHead({
      title: `UPI Statistics Dashboard: Volume, Value & Market Share${loaderData?.monthSuffix ?? ""}`,
      description:
        "India's UPI statistics, updated monthly from NPCI data: transaction volume and value, app market share, state-wise usage and the latest NPCI circulars.",
      path: "/",
    }),
  component: OverviewPage,
});

const MAP_METRICS: MapMetric[] = ["volume", "value", "txnsPerCapita", "spendsPerCapita"];
const MAP_METRIC_LABELS: Record<MapMetric, string> = {
  volume: "Volume",
  value: "Value",
  txnsPerCapita: "Txns per Capita",
  spendsPerCapita: "Spends per Capita",
};

const EMPTY_POPULATIONS = new Map<string, number>();

function OverviewPage() {
  const { year, month, metric } = useDashboard();
  const [mapMetric, setMapMetric] = useState<MapMetric>("volume");
  const [selected, setSelected] = useState<string[]>([]);

  const { availableMonths } = useAvailableMonths();
  const { rows: current, isPending: loading } = useMonthData(year, month);
  const prevM = getPreviousMonth(availableMonths, year, month);
  const { rows: previous } = useMonthData(prevM?.year ?? null, prevM?.month ?? null);
  const stateData = useStatewise(year, month);
  const populations = usePopulations() ?? EMPTY_POPULATIONS;
  const { allMonths } = useAllMonths();
  const seasonalityMatrix = useSeasonalityMatrix(metric);
  const allApps = useUniqueApps();
  const { data: p2pm } = useP2PM();

  // Headline totals use NPCI's official P2P/P2M total (upi_p2p_p2m) so they match
  // the Spending page; months without a row there fall back to the app-level sum.
  const officialTotals = useMemo(() => {
    const m = new Map<string, { vol: number; val: number }>();
    for (const r of p2pm) {
      m.set(`${r.year}-${r.month}`, { vol: r.total_volume_mn, val: r.total_value_cr });
    }
    return m;
  }, [p2pm]);
  const totalFor = (
    y: number | null,
    mo: string | null,
    rows: { cit_volume_mn: number; cit_value_cr: number }[],
    m: "volume" | "value",
  ) => {
    const off = y != null && mo != null ? officialTotals.get(`${y}-${mo}`) : undefined;
    if (off) return m === "volume" ? off.vol : off.val;
    return rows.reduce((a, r) => a + (m === "volume" ? r.cit_volume_mn : r.cit_value_cr), 0);
  };

  const trendRows = useMemo(
    () =>
      allMonths.length && selected.length
        ? multiAppTrendFrom(allMonths, selected, 24, year, month)
        : [],
    [allMonths, selected, year, month],
  );

  // Default selection: top-3 apps by volume, set once when data first arrives
  const defaultsSet = useRef(false);
  useEffect(() => {
    if (defaultsSet.current || selected.length > 0 || !current.length) return;
    defaultsSet.current = true;
    setSelected(
      [...current]
        .sort((a, b) => b.cit_volume_mn - a.cit_volume_mn)
        .slice(0, 3)
        .map((r) => r.app_name),
    );
  }, [current, selected.length]);

  // Last-12-months ecosystem total, derived from the shared history
  const ecosystemTrend = useMemo(() => {
    if (!allMonths.length) return [];
    const endIdx = allMonths.findIndex((m) => m.year === year && m.month === month);
    if (endIdx < 0) return [];
    const startIdx = Math.max(0, endIdx - 11);
    return allMonths.slice(startIdx, endIdx + 1).map((b) => ({
      label: `${b.month} '${String(b.year).slice(2)}`,
      volume_mn: totalFor(b.year, b.month, b.rows, "volume"),
      value_cr: totalFor(b.year, b.month, b.rows, "value"),
    }));
  }, [allMonths, year, month, officialTotals]);

  // "Where to next" data points — pinned to the latest published month, not
  // the scrubber selection, so the cards always show what's new.
  const whereToNext = useMemo(() => {
    const lb = allMonths[allMonths.length - 1];
    if (!lb) return { latest: null, ytd: null };
    const prev = allMonths[allMonths.length - 2];
    const volumeMn = totalFor(lb.year, lb.month, lb.rows, "volume");
    const prevVol = prev ? totalFor(prev.year, prev.month, prev.rows, "volume") : 0;
    const sumVol = (bs: typeof allMonths) =>
      bs.reduce((a, b) => a + totalFor(b.year, b.month, b.rows, "volume"), 0);
    const thisYear = allMonths.filter((b) => b.year === lb.year);
    const lastYear = allMonths.filter((b) => b.year === lb.year - 1 && b.month_num <= lb.month_num);
    const lastYearVol = sumVol(lastYear);
    const first = thisYear[0];
    return {
      latest: {
        label: `${lb.month} ${lb.year}`,
        volumeMn,
        momPct: prevVol ? ((volumeMn - prevVol) / prevVol) * 100 : null,
      },
      ytd:
        lastYearVol && lastYear.length === thisYear.length
          ? {
              label:
                first && first !== lb
                  ? `${first.month}–${lb.month} ${lb.year}`
                  : `${lb.month} ${lb.year}`,
              growthPct: ((sumVol(thisYear) - lastYearVol) / lastYearVol) * 100,
            }
          : null,
    };
  }, [allMonths, officialTotals]);

  const sorted = useMemo(
    () =>
      [...current].sort((a, b) =>
        metric === "volume" ? b.cit_volume_mn - a.cit_volume_mn : b.cit_value_cr - a.cit_value_cr,
      ),
    [current, metric],
  );

  const total = totalFor(year, month, sorted, metric);
  const prevTotal = totalFor(prevM?.year ?? null, prevM?.month ?? null, previous, metric);
  const mom = prevTotal ? ((total - prevTotal) / prevTotal) * 100 : 0;

  // Volume/value totals independent of the metric toggle — "This month in
  // UPI" always shows both, unlike the toggle-driven hero card below it.
  const totalVolumeMn = totalFor(year, month, current, "volume");
  const totalValueCr = totalFor(year, month, current, "value");
  const prevVolumeMn = totalFor(prevM?.year ?? null, prevM?.month ?? null, previous, "volume");
  const prevValueCr = totalFor(prevM?.year ?? null, prevM?.month ?? null, previous, "value");
  const momVolume = prevVolumeMn ? ((totalVolumeMn - prevVolumeMn) / prevVolumeMn) * 100 : 0;
  const momValue = prevValueCr ? ((totalValueCr - prevValueCr) / prevValueCr) * 100 : 0;
  const ticket = ticketRupees(totalValueCr, totalVolumeMn);
  const prevTicket = ticketRupees(prevValueCr, prevVolumeMn);
  const momTicket = prevTicket ? ((ticket - prevTicket) / prevTicket) * 100 : 0;

  const top4 = sorted.slice(0, 4);
  const top10 = sorted.slice(0, 10);
  const previousByApp = useMemo(
    () => new Map(previous.map((r) => [r.app_name, r])),
    [previous],
  );
  const leaderboardTip = useHoverTip();

  // State leaderboard — driven by mapMetric so it always matches the map view
  const stateLeaderboard = useMemo(() => {
    if (!stateData.length) return [];
    const isGeo = (s: string) =>
      s.trim() !== "" &&
      !s.toLowerCase().includes("unclassified") &&
      !s.toLowerCase().includes("total");
    const statewiseRows = stateData.filter((r) => r.district === "" && isGeo(r.state_union_territory));
    const totalRows = stateData.filter(
      (r) =>
        r.district === "" &&
        r.state_union_territory.toLowerCase().endsWith(" total") &&
        !r.state_union_territory.toLowerCase().includes("unclassified"),
    );
    const source = statewiseRows.length > 0 ? statewiseRows : totalRows;

    const rows = source.map((r) => {
      const name = r.state_union_territory.replace(/ total$/i, "").trim();
      const tpc = calcPerCapita(r.volume_in_mn, name, populations);
      const spc = calcSpendsPerCapita(r.value_in_cr, name, populations);
      return { name, volume: r.volume_in_mn, value: r.value_in_cr, tpc, spc };
    });

    const getVal = (r: typeof rows[0]) => {
      if (mapMetric === "txnsPerCapita") return r.tpc ?? 0;
      if (mapMetric === "spendsPerCapita") return r.spc ?? 0;
      if (mapMetric === "value") return r.value;
      return r.volume;
    };

    const isPerCapitaMode = mapMetric === "txnsPerCapita" || mapMetric === "spendsPerCapita";
    const sum = rows.reduce((a, r) => a + getVal(r), 0);

    const validCount = rows.filter((r) => getVal(r) > 0).length;
    const avg = validCount > 0 ? sum / validCount : 0;

    return rows
      .map((r) => {
        const metricValue = getVal(r);
        const pctShare = sum > 0 ? (metricValue / sum) * 100 : 0;
        const pctVsAvg = avg > 0 ? ((metricValue - avg) / avg) * 100 : 0;
        return {
          ...r,
          displayName: r.name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
          metricValue,
          share: pctShare, // kept for generateNarrative compatibility
          shareLabel: isPerCapitaMode
            ? `${pctVsAvg >= 0 ? "+" : ""}${pctVsAvg.toFixed(1)}% avg`
            : `${pctShare.toFixed(1)}%`,
        };
      })
      .filter((r) => r.metricValue > 0)
      .sort((a, b) => b.metricValue - a.metricValue);
  }, [stateData, metric, mapMetric, populations]);

  // Largest merchant category for the selected month (falls back to latest MCC month).
  const { mccRows } = useMccData();
  const topCategory = useMemo(() => {
    if (!mccRows.length) return null;
    const hasSelected = mccRows.some((r) => r.year === year && r.month === month);
    const eff = hasSelected ? { year, month } : latestMccMonth(mccRows);
    if (!eff) return null;
    const rows = mccForMonth(mccRows, eff.year, eff.month, false);
    if (!rows.length) return null;
    const top = [...rows].sort((a, b) => pickMccMetric(b, metric) - pickMccMetric(a, metric))[0];
    return { top, isLatest: eff.year === year && eff.month === month };
  }, [mccRows, year, month, metric]);

  if (loading && current.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground font-mono text-xs uppercase tracking-widest">
        Loading…
      </div>
    );
  }

  const metricLabel = metric === "volume" ? "Volume (Mn txns)" : "Value (₹ Cr)";
  const totalDisplay =
    metric === "volume"
      ? `${(total / 1000).toFixed(2)}B`
      : `₹${(total / 100000).toFixed(2)}L Cr`;

  return (
    <div className="grid grid-cols-12 gap-5">
      <div className="col-span-12">
        <NewCircularsBanner />
      </div>

      {/* Key stats, as metric tiles */}
      {current.length > 0 && (
        <BentoCard className="col-span-12 lg:col-span-8" tone="dark">
          <h1>
            <CardLabel className="text-background/60">This month in UPI</CardLabel>
          </h1>
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-6">
            <Stat
              label="Total volume"
              value={`${(totalVolumeMn / 1000).toFixed(2)}B`}
              delta={momVolume}
            />
            <Stat
              label="Total value"
              value={`₹${(totalValueCr / 100000).toFixed(2)}L Cr`}
              delta={momValue}
            />
            <Stat label="Avg ticket" value={fmtTicket(ticket)} delta={momTicket} />
            {topCategory && (
              <Link to="/dashboard/spending" className="block hover:opacity-80 transition-opacity">
                <Stat label="Top category" value={topCategory.top.description} />
              </Link>
            )}
          </div>
        </BentoCard>
      )}

      {/* Hero */}
      <BentoCard className="col-span-12 lg:col-span-8 min-h-[280px] flex flex-col justify-between">
        <div className="flex justify-between items-start gap-4">
          <div className="flex-1">
            <CardLabel>Total {metricLabel} — {month} {year}</CardLabel>
            <h2 className="font-serif text-6xl lg:text-8xl mt-3 leading-[0.9] animate-number">
              {totalDisplay}
            </h2>
            <div className="mt-4 flex items-baseline gap-3">
              <span
                className={`font-mono text-sm font-medium ${mom >= 0 ? "text-emerald-600" : "text-rose-600"}`}
              >
                {mom >= 0 ? "▲" : "▼"} {Math.abs(mom).toFixed(2)}%
              </span>
              <span className="text-xs text-muted-foreground">vs previous month</span>
            </div>
          </div>
        </div>
        <div className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardLabel>UPI trajectory · last 12 months</CardLabel>
            <ComboLegend />
          </div>
          <ComboTrendChart data={ecosystemTrend} height={150} showAxes={false} />
        </div>
      </BentoCard>

      {/* Latest circulars — pinned beside the "This month" and hero rows on
          desktop (row 1 is the banner slot) so it sits above the fold at
          1366×768; on mobile it follows the hero. */}
      <LatestCirculars className="col-span-12 lg:col-span-4 lg:col-start-9 lg:row-start-2 lg:row-span-2" />

      {/* Where to next — one card per section, each with a live data point */}
      <WhereToNext
        latest={whereToNext.latest}
        ytd={whereToNext.ytd}
        topApps={sorted.slice(0, 5).map((r) => ({
          name: r.app_name,
          share: total
            ? ((metric === "volume" ? r.cit_volume_mn : r.cit_value_cr) / total) * 100
            : 0,
          logoDomain: r.logo_domain ?? null,
        }))}
        metricLabel={`${metric} share`}
        topCategory={topCategory?.top.description ?? null}
      />

      {/* Top 4 cards */}
      {top4.map((row, i) => {
        const value = metric === "volume" ? row.cit_volume_mn : row.cit_value_cr;
        const share = total ? (value / total) * 100 : 0;
        return (
          <Link
            key={row.app_name}
            to="/dashboard/app/$appName"
            params={{ appName: appSlug(row.app_name) }}
            className="col-span-12 md:col-span-6 lg:col-span-3"
          >
            <BentoCard
              delay={160 + i * 60}
              className="min-h-[180px] h-full flex flex-col justify-between hover:ring-primary/40 hover:shadow-md cursor-pointer transition-all group"
            >
              <div className="flex justify-between items-start">
                <AppLogo app={row.app_name} domain={row.logo_domain} size={40} rounded="lg" />
                <span className="font-mono text-xs text-muted-foreground">#0{i + 1}</span>
              </div>
              <div className="mt-6">
                <h4 className="font-serif text-2xl group-hover:text-primary transition-colors">{row.app_name}</h4>
                <p className="mt-1 font-mono text-2xl font-medium text-primary tabular-nums">
                  {metric === "volume"
                    ? `${formatNumber(row.cit_volume_mn * 1e6, 1)}`
                    : `₹${formatIndianNumber(row.cit_value_cr)} Cr`}
                </p>
                <div className="mt-3 h-1 w-full bg-foreground/5 rounded-full overflow-hidden">
                  <div className="h-full bg-primary" style={{ width: `${Math.min(100, share)}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    {share.toFixed(2)}% share
                  </p>
                  <span className="font-mono text-[10px] text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
                    View stats ↗
                  </span>
                </div>
              </div>
            </BentoCard>
          </Link>
        );
      })}

      {/* Rank movers */}
      <RankMovers current={current} previous={previous} metric={metric} delays={[300, 340]} />

      {/* India state map + leaderboard — full width */}
      <BentoCard className="col-span-12 h-full flex flex-col" delay={380}>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <CardLabel>UPI by State · {month} {year}</CardLabel>
            <h3 className="font-serif text-2xl mt-1">Geographic distribution</h3>
          </div>
          {/* Map metric toggle */}
          <div className="flex flex-wrap items-center rounded-lg border border-foreground/10 overflow-hidden text-[10px] font-mono uppercase tracking-wider shrink-0">
            {MAP_METRICS.map((m) => (
              <button
                key={m}
                onClick={() => setMapMetric(m)}
                className={`px-3 py-1.5 transition-colors ${
                  mapMetric === m
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:bg-foreground/5"
                }`}
              >
                {MAP_METRIC_LABELS[m]}
              </button>
            ))}
          </div>
        </div>

        {stateLeaderboard.length > 0 ? (
          <>
            <div className="mt-4 flex-1 grid gap-6 grid-cols-1 md:grid-cols-[2fr_3fr]">
              {/* State leaderboard */}
              <ol className="overflow-y-auto h-[560px] space-y-0.5 pr-1">
                {stateLeaderboard.map((row, i) => {
                  const w = (row.metricValue / stateLeaderboard[0].metricValue) * 100;
                  return (
                    <li
                      key={row.name}
                      className="grid grid-cols-[28px_minmax(110px,1fr)_1fr_82px] items-center gap-3 py-2 border-b border-foreground/[0.04] last:border-0"
                    >
                      <span className="font-mono text-[10px] text-muted-foreground leading-none">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="font-medium text-xs truncate leading-none">
                        {row.displayName}
                      </span>
                      <div className="h-1.5 w-full bg-foreground/5 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary/75"
                          style={{
                            width: `${w}%`,
                            transition: "width .5s cubic-bezier(.16,1,.3,1)",
                          }}
                        />
                      </div>
                      <div className="text-right leading-none">
                        <span className="font-mono text-[10px] text-primary tabular-nums block">
                          {mapMetric === "txnsPerCapita"
                            ? `${(row.tpc ?? 0).toFixed(2)}`
                            : mapMetric === "spendsPerCapita"
                              ? `₹${(row.spc ?? 0).toFixed(0)}`
                              : mapMetric === "value"
                                ? `₹${formatIndianNumber(row.value)}`
                                : `${row.volume.toFixed(1)}M`}
                        </span>
                        <span className="font-mono text-[9px] text-muted-foreground block mt-0.5">
                          {row.shareLabel}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {/* Map — hover a state for its figures */}
              <div className="h-[560px]">
                <StateMap
                  data={stateData}
                  mapMetric={mapMetric}
                  populations={populations}
                  rankedNames={stateLeaderboard.map((r) => r.name.toUpperCase())}
                />
              </div>
            </div>

            {/* Per-capita insights — shown only when per-capita mode is active */}
            {(mapMetric === "txnsPerCapita" || mapMetric === "spendsPerCapita") && (
              <PerCapitaInsights
                stateData={stateData}
                populations={populations}
                mapMetric={mapMetric}
              />
            )}
          </>
        ) : (
          <p className="mt-6 font-mono text-xs text-muted-foreground uppercase tracking-widest">
            No statewise data available for this period
          </p>
        )}
      </BentoCard>

      {/* Biggest % movers — half width, shares row with Top 10 leaderboard */}
      {prevM && (
        <BiggestMovers
          current={current}
          previous={previous}
          metric={metric}
          total={total}
          prevLabel={prevM.month}
          className="col-span-12 xl:col-span-6 min-h-[180px]"
          delay={400}
        />
      )}

      {/* Top 10 ranked list */}
      <BentoCard className="col-span-12 xl:col-span-6 h-full flex flex-col" delay={420}>
        <div className="flex items-center justify-between mb-6">
          <div>
            <CardLabel>Top 10 · {metric === "volume" ? "by volume" : "by value"}</CardLabel>
            <h3 className="font-serif text-2xl mt-1">Leaderboard</h3>
          </div>
        </div>
        <div ref={leaderboardTip.ref} className="relative">
          <ol className="space-y-1 h-[560px] overflow-y-auto pr-1" onScroll={leaderboardTip.hide}>
            {top10.map((row, i) => {
              const value = metric === "volume" ? row.cit_volume_mn : row.cit_value_cr;
              const max = metric === "volume" ? top10[0].cit_volume_mn : top10[0].cit_value_cr;
              const w = (value / max) * 100;
              const prev = previousByApp.get(row.app_name);
              const prevValue = prev ? (metric === "volume" ? prev.cit_volume_mn : prev.cit_value_cr) : 0;
              const change = prevValue > 0 ? (value / prevValue - 1) * 100 : null;
              return (
                <Link
                  key={row.app_name}
                  to="/dashboard/app/$appName"
                  params={{ appName: appSlug(row.app_name) }}
                  onMouseMove={(e) =>
                    leaderboardTip.show(e, {
                      title: `#${i + 1} ${row.app_name} · ${month} ${year}`,
                      lines: [
                        ...(change != null && prevM
                          ? [
                              {
                                label: `${metric === "volume" ? "Volume" : "Value"} vs ${prevM.month}`,
                                value: signedPct(change),
                                tone: change >= 0 ? ("up" as const) : ("down" as const),
                              },
                            ]
                          : []),
                        ...appTipLines(row, prev, metric, total, prevM?.month ?? "Prev"),
                      ],
                    })
                  }
                  onMouseLeave={leaderboardTip.hide}
                  className="grid grid-cols-[28px_minmax(120px,160px)_1fr_92px] items-center gap-3 py-2 border-b border-foreground/[0.04] last:border-0 hover:bg-foreground/[0.03] rounded-lg px-2 -mx-2 transition-colors cursor-pointer group"
                >
                  <span className="font-mono text-xs text-muted-foreground">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="font-medium text-sm truncate inline-flex items-center gap-2.5 group-hover:text-primary transition-colors">
                    <AppLogo app={row.app_name} domain={row.logo_domain} size={22} />
                    {row.app_name}
                  </span>
                  <div className="h-2 bg-foreground/5 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary/80"
                      style={{ width: `${w}%`, transition: "width .6s cubic-bezier(.16,1,.3,1)" }}
                    />
                  </div>
                  <span className="font-mono text-xs tabular-nums text-right">
                    {metric === "volume"
                      ? `${row.cit_volume_mn.toFixed(1)}M`
                      : `₹${formatIndianNumber(row.cit_value_cr)}`}
                  </span>
                </Link>
              );
            })}
          </ol>
          <HoverTip tip={leaderboardTip.tip} containerRef={leaderboardTip.ref} />
        </div>
      </BentoCard>

      {/* Festival effect / seasonality heatmap */}
      {seasonalityMatrix.length > 0 && (
        <BentoCard className="col-span-12" delay={460}>
          <CardLabel>Seasonality · MoM growth by month</CardLabel>
          <h3 className="font-serif text-2xl mt-1 mb-6">The festival effect</h3>
          <SeasonalityHeatmap matrix={seasonalityMatrix} />
        </BentoCard>
      )}

      <TrajectoryCard
        selected={selected}
        onChangeSelected={setSelected}
        allApps={allApps}
        trendRows={trendRows}
      />
      <PremiumnessCard current={current} />
      <TicketSizeCard selected={selected} trendRows={trendRows} current={current} />
    </div>
  );
}


function Stat({ label, value, delta }: { label: string; value: string; delta?: number }) {
  return (
    <div>
      <p className="font-mono text-[9px] uppercase tracking-widest text-background/50">{label}</p>
      <p className="font-serif text-3xl mt-1.5 text-background">{value}</p>
      {delta != null && (
        <p
          className={`font-mono text-xs mt-1.5 ${delta >= 0 ? "text-emerald-400" : "text-rose-400"}`}
        >
          {delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(2)}% vs prev month
        </p>
      )}
    </div>
  );
}
