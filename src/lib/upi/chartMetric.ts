import { useCallback, useState } from "react";
import { analytics, type ChartMetric } from "@/lib/analytics";
import { formatIndianNumber, formatNumber } from "@/lib/upi/queries";

/** Average ticket in ₹: value (₹ Cr) ÷ volume (Mn txns). */
export function ticketRupees(valueCr: number, volumeMn: number): number {
  return volumeMn ? (valueCr * 1e7) / (volumeMn * 1e6) : 0;
}

export const fmtVolume = (mn: number) => formatNumber(mn * 1e6, 1);

export function fmtValue(cr: number): string {
  if (cr >= 1e5) return `₹${(cr / 1e5).toFixed(2)}L Cr`;
  if (cr >= 1e3) return `₹${(cr / 1e3).toFixed(1)}K Cr`;
  return `₹${cr.toFixed(cr < 10 ? 2 : 0)} Cr`;
}

export const fmtTicket = (rs: number) => `₹${formatIndianNumber(rs)}`;

/** Chart-level metric view, defaulting to both. Changes fire metric_toggled with scope "chart". */
export function useChartMetric(initial: ChartMetric = "both") {
  const [view, setView] = useState<ChartMetric>(initial);
  const change = useCallback((m: ChartMetric) => {
    setView(m);
    analytics.metricToggled(m, "chart");
  }, []);
  return [view, change] as const;
}
