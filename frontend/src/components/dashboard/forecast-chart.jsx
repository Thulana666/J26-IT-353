"use client";

import { Area, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Observed sales, then normal and event-aware expected demand with the
// event-aware 10-90% range. Same chart tokens as the other dashboards.
const COLORS = { observed: "var(--chart-2)", normal: "var(--chart-axis)", aware: "var(--chart-3)", band: "var(--chart-3)" };
const GRID = "var(--chart-grid)";
const AXIS = { fontSize: 11, fill: "var(--chart-axis)" };
const tooltipStyle = {
  contentStyle: { borderRadius: 8, border: "1px solid var(--border)", background: "var(--popover)", color: "var(--popover-foreground)", fontSize: 12 },
  labelStyle: { color: "var(--popover-foreground)", fontWeight: 500 },
};
const shortDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
const num = (v) => (v === null || v === undefined ? "–" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(v));

export function ForecastChart({ observed = [], days, unit = "units" }) {
  const lastObserved = observed.at(-1)?.date;
  const data = [
    ...observed.map((d) => ({ date: d.date, observed: d.stockout ? null : d.qty })),
    ...days.map((d) => ({
      date: d.date,
      normal: d.normal,
      eventAware: d.eventAware,
      band: d.lower !== null && d.upper !== null ? [d.lower, d.upper] : null,
    })),
  ];
  return (
    <div style={{ width: "100%", height: 280 }} role="img" aria-label={`Quantity per day, counted per ${unit}: observed sales and forecast demand`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={28} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={40} allowDecimals={false} />
          <Tooltip
            {...tooltipStyle}
            labelFormatter={shortDate}
            formatter={(value, name) => [Array.isArray(value) ? `${num(value[0])} – ${num(value[1])}` : num(value), name]}
          />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
          {lastObserved && <ReferenceLine x={lastObserved} stroke="var(--chart-axis)" strokeDasharray="3 3" />}
          <Area dataKey="band" name="Likely range, with events" stroke="none" fill={COLORS.band} fillOpacity={0.15} isAnimationActive={false} />
          <Line dataKey="observed" name="Sold" stroke={COLORS.observed} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
          <Line dataKey="normal" name="Past sales only" stroke={COLORS.normal} strokeWidth={2} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
          <Line dataKey="eventAware" name="With events" stroke={COLORS.aware} strokeWidth={2} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
