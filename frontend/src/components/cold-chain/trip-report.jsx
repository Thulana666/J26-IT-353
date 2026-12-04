import { formatDateTime, formatDuration, formatHumidity, formatSpeed, formatTemp, rangeLabel } from "@/lib/cold-chain/format";
import { DefinitionList, EmptyState } from "@/components/pharmacy/ui";
import { ToneBadge } from "@/components/cold-chain/badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Trip report (GET /shipments/:id/report): statistics over every reading of
// the trip, by sensor time. Missing values are counted, not hidden.
export function TripReport({ report, limits, truncated = false }) {
  const { trip, readings, temperature, humidity, movement } = report;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Trip report</CardTitle>
        <CardDescription>
          {trip.inProgress ? "Trip in progress: figures so far" : "Whole trip"}, from {count(readings.count, "reading")}
          {truncated ? " (the report reads at most 20,000 readings)" : ""}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {readings.count === 0 ? (
          <EmptyState title="No readings for this trip" />
        ) : (
          <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
            <DefinitionList
              items={[
                ["Started", trip.startedAt ? formatDateTime(trip.startedAt) : "—"],
                ["Ended", trip.endedAt ? formatDateTime(trip.endedAt) : "In progress"],
                ["Duration", trip.durationMinutes !== null ? formatDuration(trip.durationMinutes) : "—"],
                ["Readings", `${formatDateTime(readings.firstAt)} – ${formatDateTime(readings.lastAt)}`],
                [
                  "Communication gaps",
                  readings.gaps ? `${readings.gaps} (longest ${formatDuration(readings.longestGapMinutes)})` : "None",
                ],
                [
                  "Missing values",
                  `temperature ${readings.missingTemperature} · humidity ${readings.missingHumidity} · GPS ${readings.missingGps}`,
                ],
                ["Delayed uploads · GPS jumps", `${readings.delayedUploads} · ${readings.gpsJumps}`],
              ]}
            />
            <DefinitionList
              items={[
                [
                  "Temperature",
                  temperature.readings ? (
                    <span key="t">
                      {formatTemp(temperature.min)} – {formatTemp(temperature.max)}{" "}
                      <span className="text-muted-foreground">(avg {formatTemp(temperature.avg)})</span>{" "}
                      {temperature.outside > 0 && <ToneBadge tone="red">{temperature.outside} outside {rangeLabel(limits.tempMinC, limits.tempMaxC, "°C")}</ToneBadge>}
                    </span>
                  ) : (
                    "No temperature readings"
                  ),
                ],
                [
                  "Humidity",
                  humidity.readings ? (
                    <span key="h">
                      {formatHumidity(humidity.min)} – {formatHumidity(humidity.max)}{" "}
                      <span className="text-muted-foreground">(avg {formatHumidity(humidity.avg)})</span>{" "}
                      {humidity.outside > 0 && <ToneBadge tone="amber">{humidity.outside} outside range</ToneBadge>}
                    </span>
                  ) : (
                    "No humidity readings"
                  ),
                ],
                [
                  "Distance",
                  movement.distanceKm !== null ? (
                    <span key="d">
                      {movement.distanceKm} km <span className="text-muted-foreground">(straight lines between {movement.gpsFixes} GPS fixes)</span>
                    </span>
                  ) : (
                    "Not enough GPS fixes"
                  ),
                ],
                ["Speed", movement.avgSpeedKmh !== null ? `avg ${formatSpeed(movement.avgSpeedKmh)} · max ${formatSpeed(movement.maxSpeedKmh)}` : "No speed readings"],
              ]}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
