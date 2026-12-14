import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartMetric } from "@/lib/analytics";
import { fmtTicket, fmtValue, fmtVolume, ticketRupees } from "@/lib/upi/chartMetric";

export interface ComboPoint {
  label: string;
  /** Transactions, millions. */
  volume_mn: number;
  /** Value, ₹ crore. */
  value_cr: number;
}

export interface ComboRefLine {
  x: string;
  color: string;
  dashed?: boolean;
  dot?: boolean;
}

const OPTIONS: { id: ChartMetric; label: string }[] = [
  { id: "both", label: "Both" },
  { id: "volume", label: "Volume" },
  { id: "value", label: "Value" },
];

export function ChartMetricToggle({
  value,
  onChange,
  className = "",
}: {
  value: ChartMetric;
  onChange: (m: ChartMetric) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Chart metric"
      className={`inline-flex items-center bg-foreground/[0.04] p-0.5 rounded-full ring-1 ring-black/5 ${className}`}
    >
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`px-3 py-1 text-[11px] font-medium rounded-full transition-all ${
            value === o.id
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const VALUE_COLOR = "var(--color-chart-2)";
const AXIS_TICK = { fontSize: 10, fontFamily: "var(--font-mono)" };

function ComboTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { payload: ComboPoint }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-sm">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        {label}
      </p>
      <dl className="mt-1.5 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5">
        <dt className="text-muted-foreground">Volume</dt>
        <dd className="text-right font-medium tabular-nums">{fmtVolume(p.volume_mn)} txns</dd>
        <dt className="text-muted-foreground">Value</dt>
        <dd className="text-right font-medium tabular-nums">{fmtValue(p.value_cr)}</dd>
        <dt className="text-muted-foreground">Avg ticket</dt>
        <dd className="text-right font-medium tabular-nums">
          {fmtTicket(ticketRupees(p.value_cr, p.volume_mn))}
        </dd>
      </dl>
    </div>
  );
}

/**
 * Volume and value over time. "both" draws volume as bars (left axis) and
 * value as a line (right axis); a single metric draws one filled area. The
 * tooltip always shows volume, value and average ticket size.
 */
export function ComboTrendChart({
  data,
  view,
  height = 320,
  refLines = [],
  showAxes = true,
  gradientId,
}: {
  data: ComboPoint[];
  view: ChartMetric;
  height?: number;
  refLines?: ComboRefLine[];
  /** false = compact chart: no y-axes or grid. */
  showAxes?: boolean;
  /** Unique per page, for the area fill gradient. */
  gradientId: string;
}) {
  const tickInterval = Math.max(0, Math.floor(data.length / 10));
  const single = view === "both" ? null : view === "volume" ? "volume_mn" : "value_cr";
  const singleColor = view === "value" ? VALUE_COLOR : "currentColor";

  return (
    <div className="w-full text-primary" style={{ height }}>
      <ResponsiveContainer>
        <ComposedChart
          data={data}
          margin={{ top: 10, right: showAxes ? 0 : 4, left: 0, bottom: 0 }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={singleColor} stopOpacity={0.25} />
              <stop offset="100%" stopColor={singleColor} stopOpacity={0} />
            </linearGradient>
          </defs>
          {showAxes && (
            <CartesianGrid stroke="var(--color-border)" strokeDasharray="2 4" vertical={false} />
          )}
          <XAxis
            dataKey="label"
            stroke="var(--color-muted-foreground)"
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            interval={tickInterval}
            hide={!showAxes}
          />
          <YAxis
            yAxisId="vol"
            hide={!showAxes || view === "value"}
            stroke="var(--color-muted-foreground)"
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => fmtVolume(v as number)}
            width={50}
          />
          <YAxis
            yAxisId="val"
            orientation={view === "value" ? "left" : "right"}
            hide={!showAxes || view === "volume"}
            stroke="var(--color-muted-foreground)"
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => fmtValue(v as number).replace(" Cr", "")}
            width={56}
          />
          <Tooltip
            content={<ComboTooltip />}
            cursor={{ fill: "var(--color-foreground)", fillOpacity: 0.04 }}
          />
          {refLines.map((r) => (
            <ReferenceLine
              key={`${r.x}-${r.color}`}
              x={r.x}
              yAxisId="vol"
              stroke={r.color}
              strokeWidth={r.dashed ? 1 : 1.5}
              strokeDasharray={r.dashed ? "3 3" : undefined}
              strokeOpacity={r.dashed ? 0.5 : 0.8}
              label={
                r.dot ? { value: "●", position: "top", fill: r.color, fontSize: 8 } : undefined
              }
            />
          ))}
          {view === "both" && (
            <Bar
              yAxisId="vol"
              dataKey="volume_mn"
              fill="currentColor"
              fillOpacity={0.28}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          )}
          {view === "both" && (
            <Line
              yAxisId="val"
              type="monotone"
              dataKey="value_cr"
              stroke={VALUE_COLOR}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          )}
          {single && (
            <Area
              yAxisId={single === "volume_mn" ? "vol" : "val"}
              type="monotone"
              dataKey={single}
              stroke={singleColor}
              strokeWidth={2}
              fill={`url(#${gradientId})`}
              isAnimationActive={false}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Small legend for the "both" view. */
export function ComboLegend({ view }: { view: ChartMetric }) {
  if (view !== "both") return null;
  return (
    <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block size-2.5 rounded-sm bg-primary/30" /> Volume (bars)
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block w-4 h-0.5 rounded" style={{ background: VALUE_COLOR }} />{" "}
        Value (line)
      </span>
    </div>
  );
}
