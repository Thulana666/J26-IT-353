import { coldChainApi } from "@/lib/cold-chain/api";
import { formatDuration } from "@/lib/cold-chain/format";
import { safe } from "@/lib/warehouse/page-data";
import { HistoryTable } from "@/components/cold-chain/history-table";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { ActivityIcon } from "@/components/icons/activity";
import { BadgeAlertIcon } from "@/components/icons/badge-alert";
import { CalendarDaysIcon } from "@/components/icons/calendar-days";
import { CircleCheckIcon } from "@/components/icons/circle-check";
import { ShieldCheckIcon } from "@/components/icons/shield-check";
import { EmptyState, LoadError } from "@/components/pharmacy/ui";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Shipment history | PharmaTwin" };

const HISTORY_LIMIT = 200;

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
            Open a row for the trip&apos;s full history: readings, alerts and predictions are kept after delivery. The bars show the share of
            readings outside each shipment&apos;s own limits.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <LoadError title="History could not be loaded" message={error} />
          ) : data.shipments.length === 0 ? (
            <EmptyState title="No delivered shipments yet" />
          ) : (
            <HistoryTable shipments={data.shipments} />
          )}
        </CardContent>
      </Card>
    </>
  );
}
