"use client";

import { useRef, useState } from "react";
import geo from "@/lib/geo/sri-lanka-districts.json";
import { cn } from "@/lib/utils";
import { HeatSwatch } from "./shared";
import styles from "./heat.module.css";

// Equirectangular projection at the island's mid latitude. Over 4 degrees the
// difference from Mercator is not visible.
const WIDTH = 400;
const HEIGHT = 660;
const PAD = 10;
const points = geo.features.flatMap((f) => f.geometry.coordinates.flat(2));
const lons = points.map((p) => p[0]);
const lats = points.map((p) => p[1]);
const west = Math.min(...lons);
const east = Math.max(...lons);
const south = Math.min(...lats);
const north = Math.max(...lats);
const squeeze = Math.cos((((south + north) / 2) * Math.PI) / 180);
const scale = Math.min((WIDTH - 2 * PAD) / ((east - west) * squeeze), (HEIGHT - 2 * PAD) / (north - south));
const offsetX = (WIDTH - (east - west) * squeeze * scale) / 2;
const offsetY = (HEIGHT - (north - south) * scale) / 2;
const x = (lon) => offsetX + (lon - west) * squeeze * scale;
const y = (lat) => offsetY + (north - lat) * scale;

function centroid(ring) {
  let area = 0;
  let cx = 0;
  let cy = 0;
  ring.forEach(([x0, y0], i) => {
    const [x1, y1] = ring[(i + 1) % ring.length];
    const cross = x0 * y1 - x1 * y0;
    area += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  });
  return { area: Math.abs(area / 2), center: [cx / (3 * area), cy / (3 * area)] };
}

const shapes = geo.features.map((feature) => {
  const polygons = feature.geometry.coordinates;
  const main = polygons.map((p) => centroid(p[0])).reduce((a, b) => (b.area > a.area ? b : a));
  return {
    name: feature.properties.name,
    path: polygons
      .flat()
      .map((ring) => `M${ring.map(([lon, lat]) => `${x(lon).toFixed(1)},${y(lat).toFixed(1)}`).join("L")}Z`)
      .join(""),
    center: [Number(x(main.center[0]).toFixed(1)), Number(y(main.center[1]).toFixed(1))],
  };
});
const shapeOf = new Map(shapes.map((s) => [s.name, s]));

const CARD_WIDTH = 256;
const GAP = 10;
const EDGE = 8;
const MEDICINE_LIMIT = 4;

// Puts the card beside the district, so it stays still and never covers it.
// Without room on either side it goes above or below.
function placeCard(district, frame) {
  const left = district.left - frame.left;
  const right = district.right - frame.left;
  const top = district.top - frame.top;
  const bottom = district.bottom - frame.top;
  const width = Math.min(CARD_WIDTH, frame.width - 2 * EDGE);
  const fitsRight = right + GAP + width <= frame.width - EDGE;
  if (fitsRight || left - GAP - width >= EDGE) {
    return {
      width,
      left: fitsRight ? right + GAP : left - GAP - width,
      ...((top + bottom) / 2 > frame.height / 2
        ? { bottom: Math.max(EDGE, frame.height - bottom) }
        : { top: Math.max(EDGE, top) }),
    };
  }
  return {
    width,
    left: Math.max(EDGE, Math.min((left + right - width) / 2, frame.width - width - EDGE)),
    ...(top > frame.height - bottom ? { bottom: frame.height - top + GAP } : { top: bottom + GAP }),
  };
}

// District map. `districts` carries each district's colour level and what its
// hover card shows: events, medicines, or a note when nothing affects it. Clicking one calls onSelect(name), clicking it again clears
// the selection. `highlighted` outlines a district pointed at elsewhere.
export function DistrictMap({ districts, selected, highlighted, onSelect, label }) {
  const frame = useRef(null);
  const [tip, setTip] = useState(null);
  const byName = new Map(districts.map((d) => [d.name, d]));

  const show = (name, element) =>
    setTip({ name, style: placeCard(element.getBoundingClientRect(), frame.current.getBoundingClientRect()) });
  const toggle = (name) => onSelect(name === selected ? null : name);
  const hover = tip && byName.get(tip.name);

  return (
    <div ref={frame} className="relative h-[480px] overflow-hidden sm:h-[640px] lg:h-[clamp(520px,calc(100dvh-9.5rem),820px)]">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="group"
        aria-label={label}
        className="absolute inset-0 h-full w-full py-3"
      >
        {shapes.map(({ name, path }) => {
          const d = byName.get(name);
          return (
            <path
              key={name}
              d={path}
              className={styles.district}
              style={{ fill: `var(--heat-${d.level})` }}
              role="button"
              // Keyboard users reach affected districts; the rest hold no event data.
              tabIndex={d.level !== "none" || name === selected ? 0 : -1}
              aria-pressed={name === selected}
              aria-label={`${name}: ${d.events.length > 0 ? d.events.map((e) => `${e.label}: ${e.status}`).join(", ") : d.note}`}
              onPointerEnter={(e) => e.pointerType !== "touch" && show(name, e.currentTarget)}
              onPointerLeave={() => setTip(null)}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && show(name, e.currentTarget)}
              onBlur={() => setTip(null)}
              onClick={() => toggle(name)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setTip(null);
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                toggle(name);
              }}
            />
          );
        })}

        {/* Outlines are drawn last so neighbours never cover them. The halo keeps
            them visible on the darkest and lightest colours. */}
        <g aria-hidden="true" fill="none" strokeLinejoin="round" pointerEvents="none">
          {[...new Set([tip?.name ?? highlighted, selected])].filter(Boolean).map((name) => (
            <g key={name}>
              <path d={shapeOf.get(name).path} stroke="var(--map-sea)" strokeWidth="5" />
              <path d={shapeOf.get(name).path} stroke="var(--foreground)" strokeWidth={name === selected ? 2.25 : 1.5} />
            </g>
          ))}
        </g>

        <g aria-hidden="true">
          {shapes.map(({ name, center }) => {
            const { level } = byName.get(name);
            return (
              <text
                key={name}
                x={center[0]}
                y={center[1]}
                className={cn(styles.label, level !== "none" && "font-medium")}
                style={{ fill: `var(--heat-ink-${level})` }}
              >
                {name.split(" ").map((word, i, all) => (
                  <tspan key={word} x={center[0]} dy={i > 0 ? "1.1em" : all.length > 1 ? "-0.5em" : 0}>{word}</tspan>
                ))}
              </text>
            );
          })}
        </g>
      </svg>

      {hover && <DistrictCard district={hover} open={hover.name === selected} style={tip.style} />}
    </div>
  );
}

function DistrictCard({ district: { name, level, events, medicines, note }, open, style }) {
  const more = medicines.length - MEDICINE_LIMIT;
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 rounded-lg bg-popover text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/15"
      style={style}
    >
      <p className="flex items-center gap-2 px-3 pt-2.5 font-semibold">
        <HeatSwatch level={level} />
        {name}
      </p>
      {events.length === 0 ? (
        <p className="px-3 pt-0.5 pb-2.5 text-muted-foreground">{note}</p>
      ) : (
        <>
          <ul className="space-y-1 px-3 pt-1.5 pb-2.5">
            {events.map((event) => (
              <li key={event.label} className="flex items-baseline justify-between gap-3">
                <span>{event.label}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">{event.signal}</span>
              </li>
            ))}
          </ul>
          {medicines.length > 0 && (
            <div className="border-t px-3 py-2">
              <p className="text-xs text-muted-foreground">Medicines that may be needed</p>
              <p className="mt-0.5">
                {medicines.slice(0, MEDICINE_LIMIT).join(", ")}
                {more > 0 && <span className="text-muted-foreground"> and {more} more</span>}
              </p>
            </div>
          )}
          <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">{open ? "Click to close details" : "Click for details and news"}</p>
        </>
      )}
    </div>
  );
}
