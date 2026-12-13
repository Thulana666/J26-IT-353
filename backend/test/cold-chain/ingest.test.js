// Readings uploaded straight to Supabase (cold_chain_ingest_readings): the
// backend's pending-reading processor, and the trip report for the history.
// The database function itself is tested in database.test.mjs.
process.env.SUPABASE_URL ??= "http://localhost:54321";
process.env.SUPABASE_SECRET_KEY ??= "test-key";

const test = require("node:test");
const assert = require("node:assert/strict");
const supabase = require("../../src/config/supabase");
const { installFakeSupabase, filterValue } = require("./fake-supabase");
const { processPendingReadings } = require("../../src/cold-chain/ingest");
const { tripReport } = require("../../src/cold-chain/report");

const SHIPMENT = "33333333-3333-4333-8333-333333333333";
const T0 = Date.parse("2026-12-03T10:00:00Z");
const MIN = 60_000;
const iso = (ms) => new Date(ms).toISOString();

let respond = () => ({ data: null, error: null });
const log = installFakeSupabase(supabase, (query) => respond(query));
const queries = (table, op) => log.filter((q) => q.table === table && (!op || q.op === op));

const monitor = {
  shipment_id: SHIPMENT,
  device_id: "dev-1",
  temp_min_c: 2,
  temp_max_c: 8,
  humidity_min_pct: null,
  humidity_max_pct: 85,
  reading_interval_seconds: 60,
  is_test: false,
  monitoring_status: "ended",
  trip_status: "delivered",
  started_at: iso(T0 - 60 * MIN),
  ended_at: iso(T0 + 60 * MIN),
  shipment: { shipment_number: "SH-000013", received_at: null },
};

const pending = [
  { id: 1, shipment_id: SHIPMENT, recorded_at: iso(T0), received_at: iso(T0 + 10_000), temperature_c: "5.20", humidity_pct: "58.5", latitude: "6.927100", longitude: "79.861200", speed_kmh: "35.5", vibration_g: null },
  // 100 km away a minute later: a GPS jump.
  { id: 2, shipment_id: SHIPMENT, recorded_at: iso(T0 + MIN), received_at: iso(T0 + MIN + 10_000), temperature_c: "5.30", humidity_pct: null, latitude: "7.827100", longitude: "79.861200", speed_kmh: null, vibration_g: null },
  // Buffered for 20 minutes during a Wi-Fi gap, and above the 8 °C limit.
  { id: 3, shipment_id: SHIPMENT, recorded_at: iso(T0 + 2 * MIN), received_at: iso(T0 + 22 * MIN), temperature_c: "9.50", humidity_pct: "60.0", latitude: null, longitude: null, speed_kmh: null, vibration_g: null },
];

function world({ rows = pending, trip = monitor } = {}) {
  log.length = 0;
  respond = (q) => {
    if (q.table === "cold_chain_readings" && q.op === "select" && q.filters.some(([m]) => m === "is")) return { data: rows, error: null };
    if (q.table === "cold_chain_shipments") return { data: trip, error: null };
    if (q.table === "cold_chain_readings" && q.op === "select" && filterValue(q, "lt", "recorded_at")) return { data: null, error: null };
    if (q.table === "cold_chain_readings" && q.op === "select") {
      return { data: { recorded_at: rows.at(-1)?.recorded_at, temperature_c: rows.at(-1)?.temperature_c, humidity_pct: rows.at(-1)?.humidity_pct }, error: null };
    }
    if (q.table === "cold_chain_readings" && q.op === "update") return { data: null, error: null };
    if (q.table === "cold_chain_alerts" && q.op === "select") return { data: [], error: null };
    if (q.table === "cold_chain_alerts" && q.op === "insert") return { data: null, error: null };
    throw new Error(`unexpected query: ${q.op} ${q.table}`);
  };
}

test("uploaded readings get quality flags, are marked processed and raise observed alerts", async () => {
  world();
  const result = await processPendingReadings({ now: T0 + 23 * MIN });
  assert.deepEqual(result, { readings: 3, shipments: 1 });

  const updates = queries("cold_chain_readings", "update");
  const flagged = updates.filter((q) => q.payload.quality_flags).map((q) => [q.payload.quality_flags, q.filters.find(([m]) => m === "in")[2]]);
  assert.deepEqual(flagged, [[["gps_jump"], [2]], [["delayed_upload"], [3]]]);
  const processed = updates.find((q) => q.payload.processed_at);
  assert.equal(processed.payload.processed_at, iso(T0 + 23 * MIN));
  assert.deepEqual(processed.filters.find(([m]) => m === "in")[2], [1, 2, 3]);

  const [alert] = queries("cold_chain_alerts", "insert");
  assert.equal(alert.payload.risk_type, "temperature_excursion");
  assert.equal(alert.payload.basis, "observed");
  assert.equal(queries("cold_chain_risk_predictions").length, 0, "no risk prediction for a delivered trip");
});

test("nothing pending: nothing is written", async () => {
  world({ rows: [] });
  assert.deepEqual(await processPendingReadings(), { readings: 0, shipments: 0 });
  assert.equal(log.filter((q) => q.op !== "select").length, 0);
});

test("a reading whose trip is gone is still marked processed (never picked up again)", async () => {
  world({ trip: null });
  await processPendingReadings({ now: T0 });
  const updates = queries("cold_chain_readings", "update");
  assert.deepEqual(updates.map((q) => Object.keys(q.payload)), [["processed_at"]]);
});

// --- Trip report -------------------------------------------------------------------

const reading = (minute, values = {}) => ({
  recordedAt: T0 + minute * MIN,
  temperatureC: 5,
  humidityPct: 60,
  latitude: null,
  longitude: null,
  speedKmh: null,
  qualityFlags: [],
  ...values,
});
const TRIP = {
  status: "delivered",
  startedAt: iso(T0 - 5 * MIN),
  deliveredAt: iso(T0 + 125 * MIN),
  tempMinC: 2,
  tempMaxC: 8,
  humidityMinPct: null,
  humidityMaxPct: 65,
  intervalSeconds: 60,
};

test("trip report: statistics over every reading, using the sensor time", () => {
  const report = tripReport(
    [
      reading(0, { temperatureC: 4, latitude: 6.9, longitude: 79.86, speedKmh: 30 }),
      reading(1, { temperatureC: 9, humidityPct: 70, latitude: 6.91, longitude: 79.86, speedKmh: 50 }),
      reading(2, { temperatureC: null, humidityPct: null, latitude: 8.5, longitude: 81, qualityFlags: ["gps_jump"] }),
      reading(30, { temperatureC: 6, latitude: 6.92, longitude: 79.86, qualityFlags: ["delayed_upload"] }),
    ],
    TRIP
  );
  assert.deepEqual(report.trip, { status: "delivered", startedAt: TRIP.startedAt, endedAt: TRIP.deliveredAt, inProgress: false, durationMinutes: 130 });
  assert.deepEqual(report.temperature, { readings: 3, min: 4, max: 9, avg: 6.33, outside: 1 });
  assert.deepEqual(report.humidity, { readings: 3, min: 60, max: 70, avg: 63.3, outside: 1 });
  assert.equal(report.readings.count, 4);
  assert.deepEqual(
    [report.readings.missingTemperature, report.readings.missingHumidity, report.readings.missingGps, report.readings.gpsJumps, report.readings.delayedUploads],
    [1, 1, 0, 1, 1]
  );
  assert.deepEqual([report.readings.gaps, report.readings.longestGapMinutes], [1, 28]);
  // 6.90 -> 6.91 -> 6.92: two steps of ~1.11 km; the jump to 8.5, 81 is left out.
  assert.ok(Math.abs(report.movement.distanceKm - 2.22) < 0.02, String(report.movement.distanceKm));
  assert.deepEqual([report.movement.gpsFixes, report.movement.avgSpeedKmh, report.movement.maxSpeedKmh], [3, 40, 50]);
  assert.deepEqual(report.route.map((p) => p.latitude), [6.9, 6.91, 6.92]);
});

test("trip report: a trip in progress, an empty trip and a long route", () => {
  const running = tripReport([], { ...TRIP, status: "in_transit", deliveredAt: null }, { now: T0 + 55 * MIN });
  assert.deepEqual([running.trip.inProgress, running.trip.durationMinutes, running.readings.count], [true, 60, 0]);
  assert.deepEqual(running.temperature, { readings: 0, min: null, max: null, avg: null, outside: 0 });
  assert.equal(running.movement.distanceKm, null);

  const long = tripReport(
    Array.from({ length: 2500 }, (_, i) => reading(i, { latitude: 6.9 + i * 0.0001, longitude: 79.86 })),
    TRIP,
    { maxRoutePoints: 1000 }
  );
  assert.ok(long.route.length <= 1001);
  assert.equal(long.route.at(-1).latitude, 6.9 + 2499 * 0.0001, "the last fix is kept");
});
