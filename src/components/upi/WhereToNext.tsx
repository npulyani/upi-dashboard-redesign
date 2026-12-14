import { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { BentoCard, CardLabel } from "@/components/upi/BentoCard";
import { AppLogo } from "@/components/upi/AppLogo";
import { useCircularsInfinite, useNewCircularsCount } from "@/lib/upi/hooks";
import { circularDisplayName, NEW_WINDOW_DAYS } from "@/lib/upi/circularText";
import { analytics, type HomeCard } from "@/lib/analytics";
import { appSlug } from "@/lib/upi/slugs";

export interface WhereToNextProps {
  /** Latest published month, independent of the month scrubber. */
  latest: { label: string; volumeMn: number; momPct: number | null } | null;
  /** Top apps for the selected month and metric, with share in %. */
  topApps: { name: string; share: number; logoDomain: string | null }[];
  metricLabel: string;
  /** Year-to-date volume vs the same months a year earlier. */
  ytd: { label: string; growthPct: number } | null;
  topCategory: string | null;
}

const cardHover =
  "hover:ring-primary/40 hover:shadow-md transition-all group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50";

function Delta({ pct, suffix }: { pct: number; suffix: string }) {
  return (
    <span className={`font-mono text-xs ${pct >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
      {pct >= 0 ? "▲" : "▼"} {Math.abs(pct).toFixed(1)}% {suffix}
    </span>
  );
}

function Go() {
  return (
    <ArrowUpRight
      className="size-4 text-muted-foreground group-hover:text-primary transition-colors"
      aria-hidden
    />
  );
}

/** Mobile: a swipeable row of cards. sm+: a 2- then 4-column grid. */
function Row({ children }: { children: ReactNode }) {
  return (
    <div className="col-span-12 -mx-6 px-6 flex gap-4 overflow-x-auto snap-x snap-mandatory pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 sm:grid sm:grid-cols-2 xl:grid-cols-4 sm:gap-5 sm:overflow-visible sm:pb-0">
      {children}
    </div>
  );
}

function Slot({ children }: { children: ReactNode }) {
  return <div className="min-w-[80%] snap-start sm:min-w-0 flex">{children}</div>;
}

const track = (card: HomeCard) => () => analytics.homeCardClicked(card);

/**
 * "Where to next" — one card per section, each with a live data point, so the
 * overview isn't a dead end. Every click fires home_card_clicked.
 */
export function WhereToNext({ latest, topApps, metricLabel, ytd, topCategory }: WhereToNextProps) {
  const newCount = useNewCircularsCount();
  // First page of the default circulars list — shared cache with the
  // Circulars page, so this also warms it.
  const { rows: circulars } = useCircularsInfinite(null, null);
  const latestCircular = circulars[0];

  return (
    <section aria-labelledby="where-next" className="contents">
      <h2 id="where-next" className="sr-only">
        Where to next
      </h2>
      <Row>
        {/* Monthly data */}
        <Slot>
          <Link to="/dashboard/data" onClick={track("data")} className="flex w-full rounded-[28px]">
            <BentoCard className={`w-full !p-6 flex flex-col justify-between gap-4 ${cardHover}`}>
              <div className="flex items-start justify-between">
                <CardLabel>Monthly data</CardLabel>
                <Go />
              </div>
              <div>
                <p className="font-serif text-3xl leading-none tabular-nums">
                  {latest ? `${(latest.volumeMn / 1000).toFixed(2)}B` : "—"}
                </p>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  {latest ? `${latest.label} transactions` : "Latest month"}
                </p>
                {latest?.momPct != null && (
                  <div className="mt-2">
                    <Delta pct={latest.momPct} suffix="vs prev month" />
                  </div>
                )}
              </div>
              <p className="text-xs font-medium group-hover:text-primary transition-colors">
                All apps, month by month
              </p>
            </BentoCard>
          </Link>
        </Slot>

        {/* Circulars */}
        <Slot>
          <Link
            to="/dashboard/circulars"
            onClick={track("circulars")}
            className="flex w-full rounded-[28px]"
          >
            <BentoCard className={`w-full !p-6 flex flex-col justify-between gap-4 ${cardHover}`}>
              <div className="flex items-start justify-between">
                <CardLabel>NPCI circulars</CardLabel>
                <Go />
              </div>
              <div>
                <p className="font-serif text-3xl leading-none tabular-nums">{newCount}</p>
                <p className="mt-1.5 text-sm text-muted-foreground">new in the last {NEW_WINDOW_DAYS} days</p>
              </div>
              {latestCircular ? (
                <p className="text-xs leading-snug">
                  <span className="font-mono text-primary">
                    {latestCircular.oc_number ?? "Latest"}
                  </span>{" "}
                  <span className="text-muted-foreground line-clamp-2">
                    {circularDisplayName(latestCircular)}
                  </span>
                </p>
              ) : (
                <p className="text-xs font-medium">Search every UPI circular</p>
              )}
            </BentoCard>
          </Link>
        </Slot>

        {/* App leaderboard — several links, so the card itself isn't one */}
        <Slot>
          <BentoCard className="w-full !p-6 flex flex-col gap-3">
            <Link
              to="/dashboard/data"
              onClick={track("apps")}
              className="flex items-start justify-between group"
            >
              <CardLabel>Top apps · {metricLabel}</CardLabel>
              <Go />
            </Link>
            <ol className="flex flex-col gap-1">
              {topApps.map((a, i) => (
                <li key={a.name}>
                  <Link
                    to="/dashboard/app/$appName"
                    params={{ appName: appSlug(a.name) }}
                    onClick={track("apps")}
                    className="flex items-center gap-2.5 rounded-lg -mx-1.5 px-1.5 py-1 hover:bg-foreground/[0.04] transition-colors"
                  >
                    <span className="font-mono text-[10px] text-muted-foreground w-3">{i + 1}</span>
                    <AppLogo app={a.name} domain={a.logoDomain} size={18} rounded="md" />
                    <span className="text-sm truncate flex-1">{a.name}</span>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {a.share.toFixed(1)}%
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </BentoCard>
        </Slot>

        {/* Year review + Spending */}
        <Slot>
          <BentoCard className="w-full !p-0 flex flex-col divide-y divide-foreground/[0.06] overflow-hidden">
            <Link
              to="/dashboard/year"
              onClick={track("year")}
              className="flex-1 p-6 flex flex-col justify-between gap-2 hover:bg-foreground/[0.02] transition-colors group"
            >
              <div className="flex items-start justify-between">
                <CardLabel>Year review</CardLabel>
                <Go />
              </div>
              <div>
                {ytd ? (
                  <>
                    <Delta pct={ytd.growthPct} suffix="volume" />
                    <p className="mt-1 text-sm text-muted-foreground">{ytd.label} vs a year ago</p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">The year, month by month</p>
                )}
              </div>
            </Link>
            <Link
              to="/dashboard/spending"
              onClick={track("spending")}
              className="flex-1 p-6 flex flex-col justify-between gap-2 hover:bg-foreground/[0.02] transition-colors group"
            >
              <div className="flex items-start justify-between">
                <CardLabel>Spending</CardLabel>
                <Go />
              </div>
              <div>
                <p className="text-sm font-medium line-clamp-2">
                  {topCategory ?? "Where UPI money goes"}
                </p>
                {topCategory && (
                  <p className="mt-0.5 text-xs text-muted-foreground">Top merchant category</p>
                )}
              </div>
            </Link>
          </BentoCard>
        </Slot>
      </Row>
    </section>
  );
}
