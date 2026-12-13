// Trip report for the shipment history (pure functions): statistics over
// every reading of one trip and its GPS route. Uses the sensor time
// (recordedAt), never the upload time, and leaves out nothing silently:
// missing values are counted, flagged GPS jumps are excluded from the route
// and the distance, and the distance is marked as straight lines between fixes.

const { haversineKm } = require("./quality");

const round = (value, digits) => (value === null ? null : Math.round(value * 10 ** digits) / 10 ** digits);
const isSet = (value) => value !== null && value !== undefined;

function stats(values, { min = null, max = null, digits = 1 } = {}) {
  const known = values.filter(isSet);
  if (known.length === 0) return { readings: 0, min: null, max: null, avg: null, outside: 0 };
  const sum = known.reduce((a, b) => a + b, 0);
  return {
    readings: known.length,
    min: Math.min(...known),
    max: Math.max(...known),
    avg: round(sum / known.length, digits),
    outside: known.filter((v) => (isSet(min) && v < min) || (isSet(max) && v > max)).length,
  };
}

// Every `step`-th point and the last, so a long route stays light to draw.
function thin(points, maxPoints) {
  if (points.length <= maxPoints) return points;
  const step = Math.ceil(points.length / maxPoints);
  const kept = points.filter((_, i) => i % step === 0);
  if (kept.at(-1) !== points.at(-1)) kept.push(points.at(-1));
  return kept;
}

// readings: [{ recordedAt (ms), temperatureC, humidityPct, latitude, longitude, speedKmh, qualityFlags }] oldest first
// trip: { status, startedAt, deliveredAt, tempMinC, tempMaxC, humidityMinPct, humidityMaxPct, intervalSeconds }
function tripReport(readings, trip, { now = Date.now(), maxRoutePoints = 1000 } = {}) {
  const started = trip.startedAt ? Date.parse(trip.startedAt) : null;
  const ended = trip.deliveredAt ? Date.parse(trip.deliveredAt) : null;
  const gapLimitMs = 3 * (trip.intervalSeconds ?? 60) * 1000;

  let longestGapMs = 0;
  let gaps = 0;
  readings.forEach((reading, i) => {
    if (i === 0) return;
    const gap = reading.recordedAt - readings[i - 1].recordedAt;
    longestGapMs = Math.max(longestGapMs, gap);
    if (gap > gapLimitMs) gaps += 1;
  });

  const fixes = readings.filter((r) => isSet(r.latitude) && isSet(r.longitude) && !(r.qualityFlags ?? []).includes("gps_jump"));
  let distanceKm = 0;
  fixes.forEach((fix, i) => {
    if (i > 0) distanceKm += haversineKm(fixes[i - 1], fix);
  });
  const speeds = readings.map((r) => r.speedKmh).filter(isSet);
  const flagged = (flag) => readings.filter((r) => (r.qualityFlags ?? []).includes(flag)).length;

  return {
    trip: {
      status: trip.status,
      startedAt: trip.startedAt ?? null,
      endedAt: trip.deliveredAt ?? null,
      inProgress: !ended,
      durationMinutes: started === null ? null : Math.round(((ended ?? now) - started) / 60_000),
    },
    readings: {
      count: readings.length,
      firstAt: readings.length ? new Date(readings[0].recordedAt).toISOString() : null,
      lastAt: readings.length ? new Date(readings.at(-1).recordedAt).toISOString() : null,
      missingTemperature: readings.filter((r) => !isSet(r.temperatureC)).length,
      missingHumidity: readings.filter((r) => !isSet(r.humidityPct)).length,
      missingGps: readings.filter((r) => !isSet(r.latitude)).length,
      delayedUploads: flagged("delayed_upload"),
      gpsJumps: flagged("gps_jump"),
      gaps,
      longestGapMinutes: Math.round(longestGapMs / 60_000),
    },
    temperature: stats(readings.map((r) => r.temperatureC), { min: trip.tempMinC, max: trip.tempMaxC, digits: 2 }),
    humidity: stats(readings.map((r) => r.humidityPct), { min: trip.humidityMinPct, max: trip.humidityMaxPct, digits: 1 }),
    movement: {
      gpsFixes: fixes.length,
      distanceKm: fixes.length > 1 ? round(distanceKm, 2) : null,
      distanceMethod: "straight lines between consecutive GPS fixes; flagged GPS jumps left out",
      avgSpeedKmh: speeds.length ? round(speeds.reduce((a, b) => a + b, 0) / speeds.length, 1) : null,
      maxSpeedKmh: speeds.length ? Math.max(...speeds) : null,
    },
    route: thin(fixes, maxRoutePoints).map((r) => ({ at: new Date(r.recordedAt).toISOString(), latitude: r.latitude, longitude: r.longitude })),
  };
}

module.exports = { tripReport };
