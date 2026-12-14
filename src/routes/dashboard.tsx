import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { CalendarDays, FileText, Home, LayoutGrid, ShoppingBag } from "lucide-react";
import { DashboardProvider, useDashboard } from "@/components/upi/DashboardContext";
import { MetricToggle, MonthScrubber } from "@/components/upi/Controls";
import { analytics } from "@/lib/analytics";
import { useAvailableMonths, useNewCircularsCount } from "@/lib/upi/hooks";
import { allMonthsQuery } from "@/lib/upi/queryOptions";
import type { Metric } from "@/lib/upi/types";

export const Route = createFileRoute("/dashboard")({
  loader: ({ context }) => {
    // Warm the shared history cache without blocking navigation or SSR.
    // Client-only: a server-side prefetch would be discarded with the request.
    if (typeof window !== "undefined") {
      void context.queryClient.prefetchQuery(allMonthsQuery());
    }
  },
  head: () => ({
    meta: [
      { title: "State of UPI — Dashboard" },
      {
        name: "description",
        content:
          "Monthly transaction volume and value across India's UPI ecosystem, 2021–2026.",
      },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap",
      },
    ],
  }),
  component: DashboardLayout,
});

const TABS = [
  { name: "Overview", short: "Home", href: "/dashboard", icon: Home },
  // App pages are drill-downs from "All apps", so they highlight it too.
  {
    name: "All apps",
    short: "Apps",
    href: "/dashboard/data",
    icon: LayoutGrid,
    also: "/dashboard/app",
  },
  { name: "Year Review", short: "Year", href: "/dashboard/year", icon: CalendarDays },
  { name: "Spending", short: "Spending", href: "/dashboard/spending", icon: ShoppingBag },
  { name: "Circulars", short: "Circulars", href: "/dashboard/circulars", icon: FileText },
] as const;

function isTabActive(t: (typeof TABS)[number], pathname: string): boolean {
  if (t.href === "/dashboard") return pathname === "/dashboard" || pathname === "/dashboard/";
  return pathname.startsWith(t.href) || ("also" in t && pathname.startsWith(t.also));
}

function DashboardLayout() {
  return (
    <DashboardProvider>
      <Shell />
    </DashboardProvider>
  );
}

function Shell() {
  const { year, month, metric, setMonthYear, setMetric } = useDashboard();
  const { latestMonth } = useAvailableMonths();

  const handleMonthChange = (y: number, m: string) => {
    analytics.monthChanged(y, m, "scrubber");
    setMonthYear(y, m);
  };

  const handleMetricChange = (m: Metric) => {
    analytics.metricToggled(m);
    setMetric(m);
  };
  const pathname = useLocation({ select: (l) => l.pathname });
  const newCirculars = useNewCircularsCount();
  const badgeFor = (t: (typeof TABS)[number]) =>
    t.href === "/dashboard/circulars" && newCirculars > 0 ? newCirculars : 0;

  // The month scrubber and value/volume toggle only govern the monthly-metrics
  // pages. Circulars is a document archive with its own controls (search + year
  // pills), so the header collapses to identity + nav there.
  const showMonthControls = !pathname.startsWith("/dashboard/circulars");

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Header */}
      <header className="border-b border-foreground/5 bg-background/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-[1400px] mx-auto px-6 lg:px-10 pt-7 pb-5">
          <div className="flex items-end justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="size-2 rounded-full bg-primary animate-pulse" />
                <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                  Live Index · NPCI
                </span>
              </div>
              <Link to="/dashboard" className="font-serif text-4xl lg:text-5xl leading-none hover:opacity-80 transition-opacity">
                State of <em className="italic">UPI</em>
              </Link>
            </div>
            <nav className="hidden md:flex bg-foreground/[0.04] p-1 rounded-full text-sm font-medium ring-1 ring-black/5 overflow-x-auto">
              {TABS.map((t) => {
                const active = isTabActive(t, pathname);
                return (
                  <Link
                    key={t.href}
                    to={t.href}
                    activeOptions={{ exact: t.href === "/dashboard" }}
                    aria-current={active ? "page" : undefined}
                    className={`px-4 py-2 rounded-full transition-all whitespace-nowrap ${
                      active
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t.name}
                    {badgeFor(t) > 0 && (
                      <span
                        className="ml-1.5 inline-flex min-w-[18px] h-[18px] px-1 items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-semibold tabular-nums align-[1px]"
                        aria-label={`${badgeFor(t)} new`}
                      >
                        {badgeFor(t)}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Controls bar (monthly-metrics pages only) */}
          {showMonthControls && (
            <div className="mt-6 flex flex-col md:flex-row items-stretch md:items-center gap-4">
              <div className="flex-1">
                <MonthScrubber year={year} month={month} onChange={handleMonthChange} />
              </div>
              <MetricToggle metric={metric} onChange={handleMetricChange} />
            </div>
          )}
        </div>
      </header>

      {/* Mobile nav — fixed bottom tab bar, always one tap away */}
      <nav
        aria-label="Sections"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-foreground/5 bg-background/90 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5">
          {TABS.map((t) => {
            const active = isTabActive(t, pathname);
            const Icon = t.icon;
            return (
              <Link
                key={t.href}
                to={t.href}
                activeOptions={{ exact: t.href === "/dashboard" }}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center gap-1 pt-2.5 pb-2 text-[10px] font-medium transition-colors ${
                  active ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                <span
                  className={`relative flex items-center justify-center h-7 w-12 rounded-full transition-colors ${
                    active ? "bg-foreground/[0.07]" : ""
                  }`}
                >
                  <Icon className="size-[18px]" aria-hidden strokeWidth={active ? 2.25 : 1.75} />
                  {badgeFor(t) > 0 && (
                    <span
                      className="absolute -top-1 right-1.5 min-w-[16px] h-4 px-1 inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[9px] font-semibold tabular-nums"
                      aria-label={`${badgeFor(t)} new`}
                    >
                      {badgeFor(t)}
                    </span>
                  )}
                </span>
                {t.short}
              </Link>
            );
          })}
        </div>
      </nav>

      <main className="max-w-[1400px] mx-auto px-6 lg:px-10 py-8 lg:py-12">
        <Outlet />
      </main>

      {/* pb clears the fixed mobile tab bar */}
      <footer className="border-t border-foreground/5 mt-16 pb-20 md:pb-0">
        <div className="max-w-[1400px] mx-auto px-6 lg:px-10 py-8 flex flex-col gap-4">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              Data: NPCI monthly reports · Jan 2021 — {latestMonth.month} {latestMonth.year}
            </p>
            <div className="flex items-center gap-4">
              <p className="font-mono text-[10px] text-muted-foreground">
                State of UPI &mdash; Made with{" "}
                <span aria-label="love">❤️</span>
                {", "}
                <span className="font-semibold" style={{ color: "#D4773A" }}>Claude</span>
                {" & "}
                <span className="font-semibold" style={{ color: "#E85D75" }}>Lovable</span>
                {" by "}
                <a
                  href="https://www.linkedin.com/in/nitinpulyani/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 hover:text-foreground transition-colors"
                >
                  Nitin Pulyani
                </a>
              </p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground/80 leading-relaxed border-t border-foreground/5 pt-4">
            Disclaimer: This website is an independent, non-commercial project built using
            publicly available data published on the{" "}
            <a
              href="https://www.npci.org.in/what-we-do/upi/upi-ecosystem-statistics"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 hover:text-foreground"
            >
              NPCI website
            </a>
            . It is not affiliated with or endorsed by NPCI or any of the UPI apps listed.
          </p>
        </div>
      </footer>
    </div>
  );
}
