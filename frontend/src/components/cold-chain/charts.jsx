"use client";

import { useId, useState } from "react";
import { Droplet, Thermometer } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  useChartHeight,
  usePlotArea,
  useYAxisScale,
} from "recharts";

// Charts for the cold-chain pages. Colours come from the theme tokens in
// globals.css, so they follow light and dark mode: one blue series per chart,
// the reserved "critical" status colour for readings outside the limits
// (always with a legend label), and recessive chrome. Text uses theme ink,
// never the series colour. Every chart has a table of readings on its page.
const C = {
  series: "var(--chart-2)",
  critical: "var(--destructive)",
  surface: "var(--card)",
  grid: "var(--chart-grid)",
  axis: "var(--border)",
  muted: "var(--chart-axis)",
  secondary: "var(--muted-foreground)",
  band: "color-mix(in oklch, var(--muted-foreground) 13%, transparent)",
};
const AXIS_TICK = { fontSize: 11, fill: C.muted };
const TIME_ZONE = "Asia/Colombo";
// Asia/Colombo is UTC+05:30 all year (no daylight saving), so time ticks can
// be aligned to local minutes, hours and midnights with a fixed offset.
const ZONE_OFFSET_MS = 330 * 60_000;
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const TIME_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880].map((m) => m * MINUTE);

const timeLabel = (ms) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE });
const dayLabel = (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: TIME_ZONE });
const fullTimeLabel = (ms) =>
  new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: TIME_ZONE });
const fmt = (value, digits = 1) => new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
const isSet = (value) => value !== null && value !== undefined;

const FLAG_LABELS = { delayed_upload: "delayed upload", gps_jump: "GPS jump", after_delivery: "after delivery" };

function Frame({ height, label, onResize, children }) {
  return (
    <div style={{ width: "100%", height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%" onResize={onResize}>
        {children}
      </ResponsiveContainer>
    </div>
  );
}

function TooltipBox({ children }) {
  return <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">{children}</div>;
}

// The keys of a chart, with optional figures (`aside`) at the right.
function LegendRow({ items, aside = null }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map(({ key, swatch, label }) => (
        <span key={key} className="inline-flex items-center gap-1.5">
          {swatch}
          {label}
        </span>
      ))}
      {aside && <span className="ml-auto tabular-nums">{aside}</span>}
    </div>
  );
}

const lineKeyOf = (color) => <span className="inline-block h-0.5 w-4 rounded-full" style={{ background: color }} />;
const lineKey = lineKeyOf(C.series);
const bandKey = <span className="inline-block size-3 rounded-sm border" style={{ background: C.band }} />;
const dotKey = (color) => <span className="inline-block size-2.5 rounded-full" style={{ background: color }} />;

// Breaks the line where no reading arrived for longer than `gapMs`, so a
// communication gap shows as a gap rather than an invented straight line.
function withGaps(points, gapMs) {
  const out = [];
  points.forEach((point, i) => {
    if (i > 0 && point.t - points[i - 1].t > gapMs) out.push({ t: points[i - 1].t + 1, gap: true });
    out.push(point);
  });
  return out;
}

// A round step for an axis: 1, 2 or 5 times a power of ten.
function niceStep(raw) {
  const power = 10 ** Math.floor(Math.log10(raw));
  const ratio = raw / power;
  return power * (ratio >= 7.5 ? 10 : ratio >= 3.5 ? 5 : ratio >= 1.5 ? 2 : 1);
}

// The value axis. It always shows the limits, so the band and the readings
// are read together; it stays inside what the sensor can measure (e.g.
// 0-100 %RH); and its gridlines sit on round values (0, 10, 20 ...).
function valueScale(values, min, max, [floor, ceil] = [-Infinity, Infinity]) {
  const all = [...values, min, max].filter(isSet);
  const lo = all.length ? Math.min(...all) : 0;
  const hi = all.length ? Math.max(...all) : 1;
  const pad = Math.max(hi - lo, 1) * 0.1;
  const domain = [Math.max(floor, lo - pad), Math.min(ceil, hi + pad)];
  const step = niceStep((domain[1] - domain[0]) / 4);
  const ticks = [];
  for (let v = Math.ceil(domain[0] / step) * step; v <= domain[1] + step * 1e-9; v += step) ticks.push(Number(v.toFixed(6)));
  return { domain, ticks, digits: Math.max(0, -Math.floor(Math.log10(step))) };
}

// Time ticks on round local times (every 5 or 10 minutes, on the hour, at
// midnight ...), at most `count` of them.
function timeTicks(t0, t1, count) {
  if (!isSet(t0) || !isSet(t1)) return { ticks: undefined, multiDay: false };
  if (t1 <= t0) return { ticks: [t0], multiDay: false };
  const step = TIME_STEPS.find((s) => (t1 - t0) / s <= count) ?? TIME_STEPS.at(-1);
  const ticks = [];
  for (let t = Math.ceil((t0 + ZONE_OFFSET_MS) / step) * step - ZONE_OFFSET_MS; t <= t1; t += step) ticks.push(t);
  const multiDay = Math.floor((t0 + ZONE_OFFSET_MS) / DAY) !== Math.floor((t1 + ZONE_OFFSET_MS) / DAY);
  return { ticks, multiDay };
}

const FILL_OPACITY = 0.3;

// The line's colour: the series colour inside the limits and the critical
// colour outside them, changing exactly where the line crosses a limit. The
// fill under the line takes the same colours, fading out towards the bottom.
function LimitPaint({ strokeId, fillId, min, max }) {
  const scale = useYAxisScale();
  const height = useChartHeight();
  const plot = usePlotArea();
  if (!scale || !height || !plot) return null;
  const at = (value, fallback) => (isSet(value) ? Math.min(1, Math.max(0, scale(value) / height)) : fallback);
  const top = at(max, 0);
  const bottom = at(min, 1);
  const plotTop = plot.y / height;
  const plotBottom = (plot.y + plot.height) / height;
  const fade = (o) => FILL_OPACITY * Math.min(1, Math.max(0, (plotBottom - o) / (plotBottom - plotTop || 1)));
  const zone = (o) => (o < top || o > bottom ? C.critical : C.series);
  const fill = [[plotTop, zone(plotTop)]];
  if (top > plotTop && top < plotBottom) fill.push([top, C.critical], [top, C.series]);
  if (bottom > plotTop && bottom < plotBottom) fill.push([bottom, C.series], [bottom, C.critical]);
  fill.push([plotBottom, zone(plotBottom)]);
  return (
    <defs>
      <linearGradient id={strokeId} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={0} y2={height}>
        <stop offset={top} stopColor={C.critical} />
        <stop offset={top} stopColor={C.series} />
        <stop offset={bottom} stopColor={C.series} />
        <stop offset={bottom} stopColor={C.critical} />
      </linearGradient>
      <linearGradient id={fillId} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={0} y2={height}>
        {fill.map(([offset, color], i) => (
          <stop key={i} offset={offset} stopColor={color} stopOpacity={fade(offset)} />
        ))}
      </linearGradient>
    </defs>
  );
}

// A limit's label at the right end of its line: outside the band where there
// is room, with a halo in the surface colour so the data line never hides it.
function limitLabel(text, above) {
  return function LimitLabel({ viewBox }) {
    if (!viewBox) return null;
    return (
      <text
        x={viewBox.x + viewBox.width - 4}
        y={above ? viewBox.y - 6 : viewBox.y + 15}
        textAnchor="end"
        fontSize={11}
        fill={C.secondary}
        stroke={C.surface}
        strokeWidth={4}
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        {text}
      </text>
    );
  };
}

const MARGIN = { top: 12, right: 12, bottom: 0, left: 0 };
const X_AXIS_HEIGHT = 28;
const Y_AXIS_WIDTH = 44;
const LABEL_ROOM_PX = 18;
const PX_PER_TIME_TICK = 80;

// One measure (temperature or humidity) of the readings against its limits.
function summarize(points, field, min, max, unit) {
  const values = points.map((p) => p[field]).filter(isSet);
  const isOutside = (v) => isSet(v) && ((isSet(max) && v > max) || (isSet(min) && v < min));
  const latest = points.findLast((p) => isSet(p[field])) ?? null;
  const latestValue = latest?.[field] ?? null;
  return {
    values,
    isOutside,
    colorOf: (v) => (isOutside(v) ? C.critical : C.series),
    outsideCount: values.filter(isOutside).length,
    hasLimits: isSet(min) || isSet(max),
    range: isSet(min) && isSet(max) ? `${fmt(min)}–${fmt(max)} ${unit}` : isSet(max) ? `≤ ${fmt(max)} ${unit}` : isSet(min) ? `≥ ${fmt(min)} ${unit}` : null,
    latest,
    latestState: !isSet(latestValue)
      ? null
      : isSet(max) && latestValue > max
        ? "above the limit"
        : isSet(min) && latestValue < min
          ? "below the limit"
          : isSet(min) || isSet(max)
            ? "within the limits"
            : null,
    stats: values.length ? { min: Math.min(...values), max: Math.max(...values), avg: values.reduce((sum, v) => sum + v, 0) / values.length } : null,
  };
}

const outsideLabel = ({ outsideCount, values }) =>
  `${outsideCount} of ${values.length} reading${values.length === 1 ? "" : "s"} (${Math.round((outsideCount / values.length) * 100)}%)`;

// Temperature or humidity over time, with the shipment's limits as a shaded
// band; the line turns to the critical colour where it leaves the band, and a
// fill in the same colours fades out below it.
//   points: [{ t (epoch ms), [field]: number | null, flags: string[] }] oldest first
//   physicalRange: what the sensor can measure, e.g. [0, 100] for humidity
//   syncId: charts with the same id (and the same points) show their tooltips together
//   showTimeAxis / showLegend: off for a band stacked above another (ConditionsPanel)
export function ConditionChart({
  points,
  field,
  name,
  unit,
  min = null,
  max = null,
  intervalSeconds = 60,
  height = 260,
  physicalRange,
  bandLabel = "Safe range",
  syncId,
  showTimeAxis = true,
  showLegend = true,
}) {
  const id = `cc-${field}-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [width, setWidth] = useState(0);

  // Same threshold as the page's gap count and the backend's "online" status.
  const data = withGaps(points, 3 * intervalSeconds * 1000);
  const { values, colorOf, outsideCount, hasLimits, range, latest, stats } = summarize(points, field, min, max, unit);

  const y = valueScale(values, min, max, physicalRange);
  const suffix = unit.startsWith("%") ? "%" : unit.startsWith("°") ? "°" : "";
  const xAxisHeight = showTimeAxis ? X_AXIS_HEIGHT : 0;
  const pxPerUnit = (height - MARGIN.top - MARGIN.bottom - xAxisHeight) / (y.domain[1] - y.domain[0] || 1);
  const maxLabelAbove = isSet(max) && (y.domain[1] - max) * pxPerUnit >= LABEL_ROOM_PX;
  const minLabelBelow = isSet(min) && (min - y.domain[0]) * pxPerUnit >= LABEL_ROOM_PX;

  const plotWidth = width - Y_AXIS_WIDTH - MARGIN.left - MARGIN.right;
  const x = timeTicks(points[0]?.t, points.at(-1)?.t, plotWidth > 0 ? Math.min(8, Math.max(2, Math.floor(plotWidth / PX_PER_TIME_TICK))) : 6);
  const xTickLabel = (ms) => (x.multiDay && (ms + ZONE_OFFSET_MS) % DAY === 0 ? dayLabel(ms) : timeLabel(ms));

  // Dots only where the line alone would not show a reading: one with no
  // reading on either side (between two gaps), and the latest reading.
  const drawn = (p) => p && !p.gap && isSet(p[field]);
  const dotted = new Set(data.filter((p, i) => drawn(p) && !drawn(data[i - 1]) && !drawn(data[i + 1])).map((p) => p.t));
  if (latest) dotted.add(latest.t);

  const renderDot = ({ cx, cy, payload, index }) =>
    dotted.has(payload?.t) && isSet(cx) && isSet(cy) ? (
      <circle key={`dot-${index}`} cx={cx} cy={cy} r={4} fill={colorOf(payload[field])} stroke={C.surface} strokeWidth={2} />
    ) : (
      <g key={`dot-${index}`} />
    );
  const renderActiveDot = ({ cx, cy, payload }) =>
    isSet(cx) && isSet(cy) && isSet(payload?.[field]) ? (
      <circle cx={cx} cy={cy} r={5} fill={colorOf(payload[field])} stroke={C.surface} strokeWidth={2} />
    ) : (
      <g />
    );

  return (
    <div>
      <Frame height={height} label={`${name} over time${hasLimits ? " with the safe range" : ""}`} onResize={(w) => setWidth(w)}>
        <ComposedChart data={data} margin={MARGIN} syncId={syncId}>
          <LimitPaint strokeId={`${id}-stroke`} fillId={`${id}-fill`} min={min} max={max} />
          <CartesianGrid vertical={false} stroke={C.grid} strokeDasharray="2 4" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            ticks={x.ticks}
            tickFormatter={xTickLabel}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: C.axis }}
            height={X_AXIS_HEIGHT}
            minTickGap={8}
            hide={!showTimeAxis}
          />
          <YAxis
            domain={y.domain}
            ticks={y.ticks}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={Y_AXIS_WIDTH}
            tickFormatter={(v) => `${fmt(v, y.digits)}${suffix}`}
          />
          {hasLimits && <ReferenceArea y1={min ?? y.domain[0]} y2={max ?? y.domain[1]} fill={C.band} fillOpacity={1} stroke="none" ifOverflow="hidden" />}
          {isSet(max) && (
            <ReferenceLine y={max} stroke={C.muted} strokeWidth={1} strokeDasharray="4 3" label={limitLabel(`Max ${fmt(max)} ${unit}`, maxLabelAbove)} />
          )}
          {isSet(min) && (
            <ReferenceLine y={min} stroke={C.muted} strokeWidth={1} strokeDasharray="4 3" label={limitLabel(`Min ${fmt(min)} ${unit}`, !minLabelBelow)} />
          )}
          <Tooltip
            cursor={{ stroke: C.muted, strokeWidth: 1, strokeDasharray: "3 3" }}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload;
              if (!active || !point || point.gap) return null;
              const value = point[field];
              const state = !isSet(value)
                ? "not measured"
                : isSet(max) && value > max
                  ? `${fmt(value - max, 2)} ${unit} above the limit`
                  : isSet(min) && value < min
                    ? `${fmt(min - value, 2)} ${unit} below the limit`
                    : hasLimits
                      ? "within the limits"
                      : null;
              return (
                <TooltipBox>
                  <div className="text-muted-foreground">{fullTimeLabel(point.t)}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 tabular-nums">
                    {isSet(value) && dotKey(colorOf(value))}
                    <span className="font-medium">
                      {name} {isSet(value) ? `${fmt(value, 2)} ${unit}` : "—"}
                    </span>
                  </div>
                  {state && <div className="text-muted-foreground">{state}</div>}
                  {point.flags?.length > 0 && <div className="text-muted-foreground">Flagged: {point.flags.map((f) => FLAG_LABELS[f] ?? f).join(", ")}</div>}
                </TooltipBox>
              );
            }}
          />
          <Area
            type="monotone"
            dataKey={field}
            name={name}
            baseValue="dataMin"
            stroke={`url(#${id}-stroke) ${C.series}`}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            fill={`url(#${id}-fill) transparent`}
            fillOpacity={1}
            dot={renderDot}
            activeDot={renderActiveDot}
            connectNulls={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </Frame>
      {showLegend && (
        <LegendRow
          items={[
            { key: "in", swatch: lineKey, label: hasLimits ? "Within the limits" : name },
            ...(outsideCount > 0 ? [{ key: "out", swatch: lineKeyOf(C.critical), label: `Outside the limits: ${outsideLabel({ outsideCount, values })}` }] : []),
            ...(range ? [{ key: "band", swatch: bandKey, label: `${bandLabel} ${range}` }] : []),
          ]}
          aside={stats && `Min ${fmt(stats.min)} · Avg ${fmt(stats.avg)} · Max ${fmt(stats.max)} ${unit}`}
        />
      )}
    </div>
  );
}

// A measure's latest value, as a status tile: an icon tinted with the colour
// of its state (blue within the limits, red outside them; the state is also
// written out), the value, and the limits it is checked against.
function ConditionChip({ icon: Icon, name, unit, field, summary, rangeLabel }) {
  const value = summary.latest?.[field] ?? null;
  const color = isSet(value) ? summary.colorOf(value) : C.muted;
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full" style={{ background: `${color}2e` }}>
        <Icon className="size-6" style={{ color }} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <div className="text-2xl leading-tight font-semibold tabular-nums">{isSet(value) ? `${fmt(value)} ${unit}` : "—"}</div>
        <div className="text-sm text-muted-foreground">
          {name}
          {summary.range && ` · ${rangeLabel} ${summary.range}`}
        </div>
        {summary.latest && (
          <div className="text-xs text-muted-foreground">
            Latest at {timeLabel(summary.latest.t)}
            {summary.latestState && ` · ${summary.latestState}`}
          </div>
        )}
      </div>
    </div>
  );
}

// Temperature and humidity of a trip together: their latest values on top,
// then one band each, stacked on a shared time axis with tooltips in step.
// Each band keeps its own scale, so the two are never read against each other.
//   points: as for ConditionChart; limits: the shipment's limits (toLimits)
export function ConditionsPanel({ points, limits, intervalSeconds = 60 }) {
  const syncId = useId();
  const measures = [
    {
      key: "temperature",
      icon: Thermometer,
      field: "temperatureC",
      name: "Temperature",
      unit: "°C",
      min: limits.tempMinC,
      max: limits.tempMaxC,
      rangeLabel: "safe",
      bandLabel: "Safe range",
      height: 220,
    },
    {
      key: "humidity",
      icon: Droplet,
      field: "humidityPct",
      name: "Humidity",
      unit: "%RH",
      min: limits.humidityMinPct,
      max: limits.humidityMaxPct,
      rangeLabel: "range",
      bandLabel: "Configured range",
      physicalRange: [0, 100],
      height: 170,
    },
  ].map((m) => ({ ...m, summary: summarize(points, m.field, m.min, m.max, m.unit) }));
  const bands = measures.filter((m) => m.summary.values.length > 0);
  const outside = bands.filter((m) => m.summary.outsideCount > 0);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {measures.map((m) => (
          <ConditionChip key={m.key} icon={m.icon} name={m.name} unit={m.unit} field={m.field} summary={m.summary} rangeLabel={m.rangeLabel} />
        ))}
      </div>
      {bands.length === 0 ? (
        <p className="text-sm text-muted-foreground">No temperature or humidity readings yet.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {bands.map((m, i) => (
            <div key={m.key}>
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {m.name} ({m.unit})
                </span>
                {m.summary.stats && (
                  <span className="tabular-nums">
                    Min {fmt(m.summary.stats.min)} · Avg {fmt(m.summary.stats.avg)} · Max {fmt(m.summary.stats.max)} {m.unit}
                  </span>
                )}
              </div>
              <ConditionChart
                points={points}
                field={m.field}
                name={m.name}
                unit={m.unit}
                min={m.min}
                max={m.max}
                intervalSeconds={intervalSeconds}
                height={m.height}
                physicalRange={m.physicalRange}
                bandLabel={m.bandLabel}
                syncId={syncId}
                showTimeAxis={i === bands.length - 1}
                showLegend={false}
              />
            </div>
          ))}
          <LegendRow
            items={[
              { key: "in", swatch: lineKey, label: "Within the limits" },
              ...(outside.length
                ? [
                    {
                      key: "out",
                      swatch: lineKeyOf(C.critical),
                      label: `Outside the limits: ${outside.map((m) => `${m.name.toLowerCase()} ${outsideLabel(m.summary)}`).join(", ")}`,
                    },
                  ]
                : []),
              ...(bands.some((m) => m.summary.hasLimits) ? [{ key: "band", swatch: bandKey, label: "Shaded: the shipment's limits" }] : []),
            ]}
          />
        </div>
      )}
    </div>
  );
}

const hiddenShape = () => <g />;
// A marker with a 2px ring in the surface colour, so it stays legible on the track.
function ringDot(color, r = 4) {
  return function RingDot({ cx, cy }) {
    return <circle cx={cx} cy={cy} r={r} fill={color} stroke={C.surface} strokeWidth={2} />;
  };
}

// GPS track without a map library: longitude across, latitude up (not to
// scale). Fixes flagged as GPS jumps are shown on their own, outside the track.
//   points: [{ t, latitude, longitude, speedKmh, flags }] oldest first
export function RouteChart({ points, height = 260 }) {
  const fixes = points.filter((p) => isSet(p.latitude) && isSet(p.longitude));
  if (fixes.length === 0) return null;
  const jumps = fixes.filter((p) => p.flags?.includes("gps_jump"));
  const track = fixes.filter((p) => !p.flags?.includes("gps_jump"));
  const latest = fixes[fixes.length - 1];

  const extent = (key) => {
    const values = track.length ? track.map((p) => p[key]) : fixes.map((p) => p[key]);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = Math.max((hi - lo) * 0.15, 0.002);
    return [lo - pad, hi + pad];
  };

  return (
    <div>
      <Frame height={height} label="GPS track of the shipment">
        <ScatterChart margin={{ top: 12, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={C.grid} />
          <XAxis
            dataKey="longitude"
            type="number"
            name="Longitude"
            domain={extent("longitude")}
            allowDataOverflow
            tickFormatter={(v) => v.toFixed(2)}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: C.axis }}
          />
          <YAxis
            dataKey="latitude"
            type="number"
            name="Latitude"
            domain={extent("latitude")}
            allowDataOverflow
            tickFormatter={(v) => v.toFixed(2)}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={52}
          />
          <Tooltip
            cursor={false}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload;
              if (!active || !point) return null;
              return (
                <TooltipBox>
                  <div className="font-medium">{fullTimeLabel(point.t)}</div>
                  <div className="tabular-nums">
                    {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
                    {isSet(point.speedKmh) && ` · ${fmt(point.speedKmh)} km/h`}
                  </div>
                  {point.flags?.includes("gps_jump") && <div className="text-muted-foreground">Flagged: implausible jump</div>}
                </TooltipBox>
              );
            }}
          />
          <Scatter data={track} line={{ stroke: C.series, strokeWidth: 2 }} shape={hiddenShape} isAnimationActive={false} />
          {jumps.length > 0 && <Scatter data={jumps} shape={ringDot(C.critical)} isAnimationActive={false} />}
          <Scatter data={[latest]} shape={ringDot(C.series, 5)} isAnimationActive={false} />
        </ScatterChart>
      </Frame>
      <LegendRow
        items={[
          { key: "track", swatch: lineKey, label: "Track (GPS fixes)" },
          { key: "latest", swatch: dotKey(C.series), label: "Latest position" },
          ...(jumps.length ? [{ key: "jump", swatch: dotKey(C.critical), label: `Flagged GPS jump (${jumps.length}); may lie outside this view` }] : []),
        ]}
      />
    </div>
  );
}
