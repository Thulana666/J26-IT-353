import { Fragment } from "react";
import Link from "next/link";
import { Droplet, Pill, Thermometer } from "lucide-react";
import { TIME_ZONE, formatDuration, formatPercent, rangeLabel } from "@/lib/cold-chain/format";
import { LevelBadge } from "@/components/dashboard/status-badges";
import { MapBadge, TestDataBadge } from "@/components/cold-chain/badges";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

// Delivered trips as a table: one row a trip, the whole row opening it.

// The warehouse shipment's status (Component 4). Every trip here has been
// delivered by its driver, so "in transit" there means the pharmacy has not
// recorded the receipt yet.
const RECEIPT_STATUS = {
  in_transit: ["Awaiting receipt", "amber"],
  received: ["Received", "green"],
  received_with_discrepancies: ["Discrepancies", "red"],
};

const isSet = (value) => value !== null && value !== undefined;
const one = (value) => (isSet(value) ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value) : "—");
const dayLabel = (value) => new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: TIME_ZONE });
const timeLabel = (value) => new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE });

function riskLevelOf(probability) {
  if (!isSet(probability)) return null;
  return probability >= 0.7 ? "high" : probability >= 0.3 ? "medium" : "low";
}

const initials = (name) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("") || "?";

const HEAD = "h-9 px-2.5 text-xs font-medium tracking-wide text-muted-foreground uppercase";
const CELL = "px-2.5 py-3.5";

function Route({ origin, destination }) {
  return (
    <div className="flex gap-2.5">
      <div className="flex flex-col items-center py-1.5" aria-hidden="true">
        <span className="size-2 rounded-full border border-muted-foreground" />
        <span className="my-0.5 w-px flex-1 bg-border" />
        <span className="size-2 rounded-full bg-foreground" />
      </div>
      <div className="flex min-w-0 flex-col gap-1" style={{ maxWidth: "9.5rem" }}>
        <span className="truncate text-xs text-muted-foreground" title={origin ?? undefined}>
          {origin ?? "Unknown origin"}
        </span>
        <span className="truncate text-sm" title={destination ?? undefined}>
          {destination ?? "Unknown pharmacy"}
        </span>
      </div>
    </div>
  );
}

// The strength's spaces are non-breaking, so "500 mg" never splits across lines.
const medicineLabel = (item) => [item.medicineName ?? "Unknown medicine", item.strength?.replace(/ /g, "\u00a0")].filter(Boolean).join(" ");

// The medicines carried: the first one, "+N more" for the rest, and every
// item with its batch and packs on hover.
function Medicines({ items }) {
  if (items.length === 0) return null;
  const details = items
    .map((item) => `${medicineLabel(item)} · batch ${item.batchNumber ?? "—"} · ${item.quantityShipped} pack${item.quantityShipped === 1 ? "" : "s"}`)
    .join("\n");
  return (
    <div className="mt-1 flex items-start gap-1 text-xs" title={details}>
      <Pill className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="line-clamp-2 whitespace-normal" style={{ maxWidth: "7.5rem" }}>
        {medicineLabel(items[0])}
        {items.length > 1 && <span className="text-muted-foreground"> +{items.length - 1} more</span>}
      </span>
    </div>
  );
}

function Trip({ trip }) {
  const { startedAt, deliveredAt, durationMinutes } = trip;
  const sameDay = startedAt && dayLabel(startedAt) === dayLabel(deliveredAt);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm">{startedAt && !sameDay ? `${dayLabel(startedAt)} → ${dayLabel(deliveredAt)}` : dayLabel(deliveredAt)}</span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {startedAt ? `${timeLabel(startedAt)} → ${timeLabel(deliveredAt)}` : `delivered ${timeLabel(deliveredAt)}, never started`}
      </span>
      {isSet(durationMinutes) && (
        <span className="w-fit rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums">{formatDuration(durationMinutes)}</span>
      )}
    </div>
  );
}

// The share of a trip's readings outside its limits, as a thin bar: the
// outside part in the measure's warning colour, the rest in green. The figure
// is always written next to it.
function ComplianceBar({ outside, total, outsideClass }) {
  const share = total ? Math.min(1, outside / total) : 0;
  return (
    <span className="flex h-1.5 w-16 shrink-0 gap-0.5" aria-hidden="true">
      {share > 0 && <span className={cn("rounded-full", outsideClass)} style={{ width: `${share * 100}%` }} />}
      {share < 1 && <span className="flex-1 rounded-full bg-emerald-500/60" />}
    </span>
  );
}

const MEASURES = [
  {
    key: "temperature",
    name: "Temperature",
    icon: Thermometer,
    unit: "°C",
    limits: (l) => rangeLabel(l.tempMinC, l.tempMaxC, "°C"),
    outsideClass: "bg-red-500",
    outsideText: "text-red-400",
  },
  {
    key: "humidity",
    name: "Humidity",
    icon: Droplet,
    unit: "%RH",
    limits: (l) => rangeLabel(l.humidityMinPct, l.humidityMaxPct, "%RH"),
    outsideClass: "bg-amber-400",
    outsideText: "text-amber-300",
  },
];

// Temperature and humidity of a trip, a line each with their bars aligned:
// the range measured, the share of readings outside the limits, and how many.
function Conditions({ summary, limits }) {
  if (!summary?.readings) return <span className="text-xs text-muted-foreground">No readings</span>;
  return (
    <div className="grid items-center gap-x-2 gap-y-2" style={{ gridTemplateColumns: "repeat(4, auto)" }}>
      {MEASURES.map((m) => {
        const stats = summary[m.key];
        const outside = stats.outside ?? 0;
        const range = m.limits(limits);
        const title = `${m.name}: ${outside} of ${summary.readings} readings outside ${range} · avg ${one(stats.avg)} ${m.unit}`;
        return (
          <Fragment key={m.key}>
            <m.icon className="size-3.5 text-muted-foreground" aria-label={m.name} />
            <span className="text-sm tabular-nums" title={title}>
              {one(stats.min)}–{one(stats.max)}
            </span>
            <ComplianceBar outside={outside} total={summary.readings} outsideClass={m.outsideClass} />
            <span className={cn("text-xs", outside > 0 ? m.outsideText : "text-muted-foreground")} title={title}>
              {outside > 0 ? `${outside} outside ${range}` : `within ${range}`}
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}

export function HistoryTable({ shipments }) {
  return (
    // w-0 min-w-full: the table scrolls inside the card on narrow screens
    // instead of widening the whole page.
    <div className="w-0 min-w-full">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={HEAD}>Shipment</TableHead>
            <TableHead className={HEAD}>Route</TableHead>
            <TableHead className={HEAD}>Driver</TableHead>
            <TableHead className={HEAD}>Trip</TableHead>
            <TableHead className={HEAD}>Conditions</TableHead>
            <TableHead className={HEAD}>Risk · alerts</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shipments.map((s) => {
            const summary = s.summary;
            const level = riskLevelOf(summary?.maxRiskProbability);
            return (
              <TableRow key={s.shipmentId} className="group relative border-border/60">
                <TableCell className={CELL}>
                  {/* The link covers the whole row (after:inset-0), so any part of it opens the trip. */}
                  <Link
                    href={`/dashboard/cold-chain/${s.shipmentId}`}
                    className="font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
                  >
                    {s.shipmentNumber}
                  </Link>
                  <div className="text-xs text-muted-foreground">{s.orderNumber ?? "No order"}</div>
                  <Medicines items={s.items ?? []} />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <MapBadge map={RECEIPT_STATUS} value={s.delivery.status} title="Pharmacy receipt of the warehouse shipment (Component 4)" />
                    {s.isTest && <TestDataBadge />}
                  </div>
                </TableCell>
                <TableCell className={CELL}>
                  <Route origin={s.origin?.name} destination={s.destination?.name} />
                </TableCell>
                <TableCell className={CELL}>
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium" aria-hidden="true">
                      {initials(s.driver?.fullName)}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm">{s.driver?.fullName ?? "No driver"}</div>
                      <div className="font-mono text-xs text-muted-foreground" title={`Sensor ${s.device?.deviceCode ?? "none"}`}>
                        {s.truck?.registrationNumber ?? "No truck"}
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className={CELL}>
                  <Trip trip={s.trip} />
                </TableCell>
                <TableCell className={CELL}>
                  <Conditions summary={summary} limits={s.limits} />
                </TableCell>
                <TableCell className={CELL}>
                  {level ? (
                    <div className="flex items-center gap-2">
                      <LevelBadge level={level} />
                      <span className="text-xs text-muted-foreground tabular-nums">max {formatPercent(summary.maxRiskProbability)}</span>
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">No prediction</span>
                  )}
                  <div className="mt-1.5 text-xs text-muted-foreground">
                    {summary?.alerts ?? 0} alert{summary?.alerts === 1 ? "" : "s"}
                    {summary?.highAlerts ? ` · ${summary.highAlerts} high` : ""}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
