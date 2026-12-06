import Link from "next/link";
import { coldChainApi } from "@/lib/cold-chain/api";
import { SHIPMENT_STATUS, formatDateTime, formatDuration, formatPercent, rangeLabel } from "@/lib/cold-chain/format";
import { safe } from "@/lib/warehouse/page-data";
import { LevelBadge } from "@/components/dashboard/status-badges";
import { MapBadge, TestDataBadge, ToneBadge } from "@/components/cold-chain/badges";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { ActivityIcon } from "@/components/icons/activity";
import { BadgeAlertIcon } from "@/components/icons/badge-alert";
import { CalendarDaysIcon } from "@/components/icons/calendar-days";
import { CircleCheckIcon } from "@/components/icons/circle-check";
import { ShieldCheckIcon } from "@/components/icons/shield-check";
import { EmptyState, LoadError } from "@/components/pharmacy/ui";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Shipment history | PharmaTwin" };

const HISTORY_LIMIT = 200;

const one = (value) => (value === null || value === undefined ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value));
const count = (value) => new Intl.NumberFormat("en-US").format(value);
const share = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");
const plural = (n, word) => `${count(n)} ${word}${n === 1 ? "" : "s"}`;
const sum = (list, pick) => list.reduce((total, item) => total + (pick(item) ?? 0), 0);

function median(list) {
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function riskLevelOf(probability) {
  if (probability === null || probability === undefined) return null;
  return probability >= 0.7 ? "high" : probability >= 0.3 ? "medium" : "low";
}

// Figures for the tiles, from real (non-test) delivered trips only. Limits are
// each shipment's own; a trip without readings counts for neither compliance
// figure, and one without a planned delivery time not for punctuality.
function historyAnalytics(shipments) {
  const trips = shipments.filter((s) => !s.isTest);
  const measured = trips.filter((s) => s.summary?.readings > 0);
  const planned = trips.filter((s) => s.delivery.expectedDeliveryAt && s.trip.deliveredAt);
  const lateMinutes = planned
    .map((s) => (Date.parse(s.trip.deliveredAt) - Date.parse(s.delivery.expectedDeliveryAt)) / 60_000)
    .filter((minutes) => minutes > 0);
  return {
    trips: trips.length,
    testTrips: shipments.length - trips.length,
    medianDuration: median(trips.map((s) => s.trip.durationMinutes).filter((m) => m !== null && m !== undefined)),
    measured: measured.length,
    temperatureOk: measured.filter((s) => s.summary.temperature.outside === 0).length,
    temperatureOutside: sum(measured, (s) => s.summary.temperature.outside),
    humidityOk: measured.filter((s) => s.summary.humidity.outside === 0).length,
    humidityOutside: sum(measured, (s) => s.summary.humidity.outside),
    planned: planned.length,
    onTime: planned.length - lateMinutes.length,
    medianDelay: median(lateMinutes),
    alerts: sum(trips, (s) => s.summary?.alerts),
    highAlerts: sum(trips, (s) => s.summary?.highAlerts),
    highAlertTrips: trips.filter((s) => s.summary?.highAlerts > 0).length,
  };
}

function HistoryAnalytics({ shipments }) {
  const a = historyAnalytics(shipments);
  const notes = [
    shipments.length >= HISTORY_LIMIT && `the latest ${HISTORY_LIMIT} delivered shipments`,
    a.testTrips > 0 && `${plural(a.testTrips, "test trip")} left out`,
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard
          label="Delivered trips"
          value={count(a.trips)}
          hint={a.medianDuration !== null ? `median trip ${formatDuration(a.medianDuration)}` : "no trip durations yet"}
          icon={CircleCheckIcon}
        />
        <StatCard
          label="Temperature within limits"
          value={share(a.temperatureOk, a.measured)}
          hint={
            a.measured
              ? `${count(a.temperatureOk)} of ${plural(a.measured, "trip")} · ${plural(a.temperatureOutside, "reading")} outside`
              : "no trips with readings yet"
          }
          icon={ShieldCheckIcon}
        />
        <StatCard
          label="Humidity within range"
          value={share(a.humidityOk, a.measured)}
          hint={
            a.measured
              ? `${count(a.humidityOk)} of ${plural(a.measured, "trip")} · ${plural(a.humidityOutside, "reading")} outside`
              : "no trips with readings yet"
          }
          icon={ActivityIcon}
        />
        <StatCard
          label="On-time delivery"
          value={share(a.onTime, a.planned)}
          hint={
            a.planned
              ? `${count(a.onTime)} of ${count(a.planned)} on time${a.medianDelay !== null ? ` · median delay ${formatDuration(a.medianDelay)}` : ""}`
              : "no planned delivery times yet"
          }
          icon={CalendarDaysIcon}
        />
        <StatCard
          label="Alerts"
          value={count(a.alerts)}
          hint={`${count(a.highAlerts)} high · in ${plural(a.highAlertTrips, "trip")}`}
          icon={BadgeAlertIcon}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Figures for {plural(a.trips, "real delivered trip")}
        {notes.length ? ` (${notes.join("; ")})` : ""}. Compliance counts trips with readings, against each shipment&apos;s own limits;
        on-time counts trips with a planned delivery time.
      </p>
    </div>
  );
}

export default async function ShipmentHistoryPage() {
  const [data, error] = await safe(coldChainApi("/shipments", { query: { tripStatus: "delivered", limit: HISTORY_LIMIT } }));
  return (
    <>
      <PageHeader title="Shipment history" description="Delivered trips with their conditions, alerts and highest predicted risk." mock={false} />
      {!error && data.shipments.length > 0 && <HistoryAnalytics shipments={data.shipments} />}
      <Card>
        <CardHeader>
          <CardTitle>Delivered shipments</CardTitle>
          <CardDescription>
            Readings, alerts and predictions are kept after delivery; open a shipment to see its full history. Readings outside
            the limits are counted against each shipment&apos;s own limits.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <LoadError title="History could not be loaded" message={error} />
          ) : data.shipments.length === 0 ? (
            <EmptyState title="No delivered shipments yet" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shipment</TableHead>
                  <TableHead>Pharmacy</TableHead>
                  <TableHead>Driver · truck · sensor</TableHead>
                  <TableHead>Trip</TableHead>
                  <TableHead>Temperature</TableHead>
                  <TableHead>Humidity</TableHead>
                  <TableHead>Risk · alerts</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.shipments.map((s) => {
                  const summary = s.summary;
                  const level = riskLevelOf(summary?.maxRiskProbability);
                  return (
                    <TableRow key={s.shipmentId}>
                      <TableCell className="align-top">
                        <Link href={`/dashboard/cold-chain/${s.shipmentId}`} className="font-medium underline-offset-4 hover:underline">
                          {s.shipmentNumber}
                        </Link>
                        <div className="text-xs text-muted-foreground">{s.orderNumber ?? ""}</div>
                        {s.isTest && <TestDataBadge />}
                      </TableCell>
                      <TableCell className="max-w-48 align-top whitespace-normal">
                        <div className="text-sm">{s.destination?.name ?? "—"}</div>
                        <div className="text-xs text-muted-foreground">from {s.origin?.name ?? "—"}</div>
                        <MapBadge map={SHIPMENT_STATUS} value={s.delivery.status} />
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="text-sm">{s.driver?.fullName ?? "—"}</div>
                        <div className="font-mono text-xs text-muted-foreground">{s.truck?.registrationNumber ?? "—"}</div>
                        <div className="font-mono text-xs text-muted-foreground">sensor {s.device?.deviceCode ?? "—"}</div>
                      </TableCell>
                      <TableCell className="align-top text-xs">
                        <div>Start {s.trip.startedAt ? formatDateTime(s.trip.startedAt) : "—"}</div>
                        <div>Delivered {formatDateTime(s.trip.deliveredAt)}</div>
                        <div className="text-muted-foreground">{s.trip.durationMinutes !== null ? formatDuration(s.trip.durationMinutes) : "—"}</div>
                      </TableCell>
                      <TableCell className="align-top text-xs">
                        {summary?.readings ? (
                          <>
                            <div className="tabular-nums">
                              {one(summary.temperature.min)}–{one(summary.temperature.max)} °C (avg {one(summary.temperature.avg)})
                            </div>
                            <div className="text-muted-foreground">limits {rangeLabel(s.limits.tempMinC, s.limits.tempMaxC, "°C")}</div>
                            {summary.temperature.outside > 0 && <ToneBadge tone="red">{summary.temperature.outside} outside</ToneBadge>}
                          </>
                        ) : (
                          <span className="text-muted-foreground">No readings</span>
                        )}
                      </TableCell>
                      <TableCell className="align-top text-xs">
                        {summary?.readings ? (
                          <>
                            <div className="tabular-nums">
                              {one(summary.humidity.min)}–{one(summary.humidity.max)} %RH
                            </div>
                            {summary.humidity.outside > 0 && <ToneBadge tone="amber">{summary.humidity.outside} outside</ToneBadge>}
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="align-top text-xs">
                        {level ? (
                          <div className="flex items-center gap-1.5">
                            <LevelBadge level={level} />
                            <span className="tabular-nums text-muted-foreground">max {formatPercent(summary.maxRiskProbability)}</span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">No prediction</span>
                        )}
                        <div className="mt-1 text-muted-foreground">
                          {summary?.alerts ?? 0} alert(s){summary?.highAlerts ? `, ${summary.highAlerts} high` : ""}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
