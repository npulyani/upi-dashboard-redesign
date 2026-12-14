import {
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
 * Volume and value over time: volume as bars (left axis), value as a line
 * (right axis). Always both — independent of the header Volume | Value
 * toggle. The tooltip shows volume, value and average ticket size.
 */
export function ComboTrendChart({
  data,
  height = 320,
  refLines = [],
  showAxes = true,
}: {
  data: ComboPoint[];
  height?: number;
  refLines?: ComboRefLine[];
  /** false = compact chart: no y-axes or grid. */
  showAxes?: boolean;
}) {
  const tickInterval = Math.max(0, Math.floor(data.length / 10));

  return (
    <div className="w-full text-primary" style={{ height }}>
      <ResponsiveContainer>
        <ComposedChart
          data={data}
          margin={{ top: 10, right: showAxes ? 0 : 4, left: 0, bottom: 0 }}
        >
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
            hide={!showAxes}
            stroke="var(--color-muted-foreground)"
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => fmtVolume(v as number)}
            width={50}
          />
          <YAxis
            yAxisId="val"
            orientation="right"
            hide={!showAxes}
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
          <Bar
            yAxisId="vol"
            dataKey="volume_mn"
            fill="currentColor"
            fillOpacity={0.28}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
          <Line
            yAxisId="val"
            type="monotone"
            dataKey="value_cr"
            stroke={VALUE_COLOR}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Small legend: which mark is which. */
export function ComboLegend() {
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
