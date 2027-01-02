// What happens after readings are stored, whichever way they arrived:
//   * POST /api/cold-chain/readings (routes/readings.js): the backend stores
//     them and calls afterReadingsStored() at once;
//   * straight to Supabase (cold_chain_ingest_readings, migration
//     20261204000000): the database files them under their trip with
//     processed_at null, and processPendingReadings() picks them up every
//     COLD_CHAIN_INGEST_INTERVAL_SECONDS (default 60, 0 = off).
// Both add the same data-quality flags, observed alerts and risk prediction.

const { supabase, previousReading, recordObservedAlerts } = require("./store");
const { evaluateRisk } = require("./risk/service");
const { unwrap } = require("./errors");
const { num } = require("./mappers");
const { qualityFlags } = require("./quality");

// The monitored shipment as ingestion needs it.
const INGEST_SELECT =
  "shipment_id, device_id, temp_min_c, temp_max_c, humidity_min_pct, humidity_max_pct, reading_interval_seconds, " +
  "is_test, monitoring_status, trip_status, started_at, ended_at, shipment:shipments!inner(shipment_number, received_at)";

const PENDING_BATCH = 1000;
const IDS_PER_UPDATE = 200;

const iso = (ms) => new Date(ms).toISOString();

// Observed alerts for the new readings, then the risk of a trip in transit.
// The readings are already stored: a failure here is logged, never thrown, so
// a device is not made to resend them.
async function afterReadingsStored(monitor, readings, now = Date.now()) {
  let alerts = null;
  try {
    alerts = await recordObservedAlerts(monitor, readings, now);
  } catch (error) {
    console.error(`[cold-chain] alert evaluation failed for ${monitor.shipment_id}: ${error.message}`);
  }
  let risk = null;
  if (monitor.trip_status === "in_transit") {
    try {
      const prediction = await evaluateRisk(monitor.shipment_id, { now });
      if (prediction) {
        risk = { riskLevel: prediction.riskLevel, riskProbability: prediction.riskProbability, riskType: prediction.riskType, isPrototype: prediction.isPrototype };
      }
    } catch (error) {
      console.error(`[cold-chain] risk evaluation failed for ${monitor.shipment_id}: ${error.message}`);
    }
  }
  return { alerts, risk };
}

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// One pass over readings uploaded straight to Supabase: flags them, marks
// them processed, then alerts and risk per trip. Oldest first, at most
// PENDING_BATCH readings a pass (the rest wait for the next one).
async function processPendingReadings({ now = Date.now() } = {}) {
  const result = await supabase
    .from("cold_chain_readings")
    .select("id, shipment_id, recorded_at, received_at, temperature_c, humidity_pct, latitude, longitude, speed_kmh, vibration_g")
    .is("processed_at", null)
    .order("recorded_at", { ascending: true })
    .limit(PENDING_BATCH);
  // 42703: no processed_at column yet (migration 20261204000000 not applied).
  if (result.error?.code === "42703") return { readings: 0, shipments: 0, migrationMissing: true };
  const pending = unwrap(result);
  const byShipment = new Map();
  for (const row of pending) {
    if (!byShipment.has(row.shipment_id)) byShipment.set(row.shipment_id, []);
    byShipment.get(row.shipment_id).push(row);
  }

  for (const [shipmentId, rows] of byShipment) {
    const monitor = unwrap(await supabase.from("cold_chain_shipments").select(INGEST_SELECT).eq("shipment_id", shipmentId).maybeSingle());
    const readings = rows.map((row) => ({
      id: row.id,
      recordedAt: Date.parse(row.recorded_at),
      receivedAt: Date.parse(row.received_at),
      temperatureC: num(row.temperature_c),
      humidityPct: num(row.humidity_pct),
      latitude: num(row.latitude),
      longitude: num(row.longitude),
      speedKmh: num(row.speed_kmh),
      vibrationG: num(row.vibration_g),
    }));

    if (monitor) {
      const flags = qualityFlags(readings, {
        previous: await previousReading(shipmentId, readings[0].recordedAt),
        intervalSeconds: monitor.reading_interval_seconds,
        deliveredAt: monitor.shipment?.received_at ?? null,
      });
      const byFlags = new Map();
      flags.forEach((list, i) => {
        if (list.length === 0) return;
        const key = list.join(",");
        if (!byFlags.has(key)) byFlags.set(key, { flags: list, ids: [] });
        byFlags.get(key).ids.push(readings[i].id);
      });
      for (const { flags: list, ids } of byFlags.values()) {
        for (const part of chunks(ids, IDS_PER_UPDATE)) {
          unwrap(await supabase.from("cold_chain_readings").update({ quality_flags: list }).in("id", part));
        }
      }
    }
    for (const part of chunks(readings.map((r) => r.id), IDS_PER_UPDATE)) {
      unwrap(await supabase.from("cold_chain_readings").update({ processed_at: iso(now) }).in("id", part));
    }
    if (monitor) await afterReadingsStored(monitor, readings, now);
  }
  return { readings: pending.length, shipments: byShipment.size };
}

// Runs processPendingReadings() every `seconds`; a pass never overlaps the
// previous one. The timer does not keep the process alive.
function startIngestProcessor(seconds) {
  let running = false;
  let warnedMissingMigration = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const { readings, shipments, migrationMissing } = await processPendingReadings();
      if (readings) console.log(`[cold-chain] processed ${readings} uploaded reading(s) for ${shipments} trip(s)`);
      // Before migration 20261204000000 there is nothing to process: say so once.
      if (migrationMissing && !warnedMissingMigration) {
        console.warn("[cold-chain] direct ESP32 uploads are off until migration 20261204000000_cold_chain_direct_ingest.sql is applied");
        warnedMissingMigration = true;
      }
    } catch (error) {
      console.error(`[cold-chain] processing uploaded readings failed: ${error.message}`);
    } finally {
      running = false;
    }
  }, seconds * 1000);
  timer.unref();
  return timer;
}

module.exports = { INGEST_SELECT, afterReadingsStored, processPendingReadings, startIngestProcessor };
