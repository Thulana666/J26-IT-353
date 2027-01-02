// Builds the raw input for demand forecasting from the database: daily demand
// per pharmacy and medicine, stock-out days, and the Component 1 events that
// cover each pharmacy's district. Used by the dataset export script (for
// training) and by the forecast API (for inference), so both see the same data.
//
// Feature engineering happens in the AI service (ai-service/demand_forecast),
// not here. This module only reads, aligns and labels the data.

const path = require("node:path");
const { pathToFileURL } = require("node:url");

const PAGE = 1000;
// Sri Lanka has no daylight saving time, so a fixed offset gives local days.
const SL_OFFSET_MS = 5.5 * 3600 * 1000;
const DAY_MS = 86_400_000;

const localDay = (ts) => new Date(new Date(ts).getTime() + SL_OFFSET_MS).toISOString().slice(0, 10);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

async function readAll(build) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

// The event-to-medicine reference map and the event topic rules live in the
// frontend (one copy for the whole project). Both files are plain ES modules.
let referenceModules;
async function reference() {
  if (!referenceModules) {
    const lib = path.resolve(__dirname, "../../../frontend/src/lib");
    const [map, intel] = await Promise.all([
      import(pathToFileURL(path.join(lib, "event-medicine-map.js")).href),
      import(pathToFileURL(path.join(lib, "event-intel.js")).href),
    ]);
    referenceModules = { referenceImpacts: map.referenceImpacts, topicOf: intel.topicOf };
  }
  return referenceModules;
}

// Daily totals from sale lines, with zeros on days without sales. A stock-out
// day (nothing on hand at the end of the day) is flagged, because a zero there
// means "could not sell", not "no demand".
function buildDailySeries(saleLines, endOfDayStock, { start, end }) {
  const length = dayDiff(start, end) + 1;
  const qty = new Array(length).fill(0);
  for (const line of saleLines) {
    const i = dayDiff(start, localDay(line.sold_at));
    if (i >= 0 && i < length) qty[i] += line.quantity;
  }
  const stockout = new Array(length).fill(false);
  let onHand = null;
  for (let i = 0; i < length; i++) {
    const day = addDays(start, i);
    if (endOfDayStock.has(day)) onHand = endOfDayStock.get(day);
    stockout[i] = onHand === 0;
  }
  return { start, end, qty, stockout };
}

// End-of-day on-hand per day for one pharmacy+medicine, summed over batches.
function endOfDayOnHand(movements) {
  const perBatch = new Map();
  const byDay = new Map();
  for (const m of movements) {
    perBatch.set(m.inventory_id, m.on_hand_after);
    let total = 0;
    for (const v of perBatch.values()) total += v;
    byDay.set(localDay(m.created_at), total);
  }
  return byDay;
}

// How an event reaches a pharmacy: its district, its province, or a report
// for the whole country. Foreign events never cover a Sri Lankan pharmacy.
function coverageFor(eventLocationIds, pharmacy, countryId) {
  if (pharmacy.district_id && eventLocationIds.has(pharmacy.district_id)) return "district";
  if (pharmacy.province_id && eventLocationIds.has(pharmacy.province_id)) return "province";
  if (countryId && eventLocationIds.has(countryId)) return "national";
  return null;
}

async function loadDataset(db, { provenance = ["synthetic_seed", "pos"], minDays = 56 } = {}) {
  const { referenceImpacts, topicOf } = await reference();

  const [locations, pharmacyRows, medicineRows] = await Promise.all([
    readAll(() => db.from("locations").select("id,name,location_type,parent_id")),
    readAll(() => db.from("pharmacies").select("id,code,name,location_id,is_active")),
    readAll(() => db.from("medicines").select("id,name,strength,unit,category:medicine_categories(name)")),
  ]);
  const locationById = new Map(locations.map((l) => [l.id, l]));
  const country = locations.find((l) => l.location_type === "country" && l.name === "Sri Lanka");

  const pharmacies = pharmacyRows
    .filter((p) => p.is_active && p.location_id && locationById.get(p.location_id)?.location_type === "district")
    .map((p) => {
      const district = locationById.get(p.location_id);
      const province = district.parent_id ? locationById.get(district.parent_id) : null;
      return { id: p.id, code: p.code, name: p.name, district_id: district.id, district: district.name,
        province_id: province?.id ?? null, province: province?.name ?? null };
    });
  const skippedPharmacies = pharmacyRows.filter((p) => p.is_active && !pharmacies.some((x) => x.id === p.id)).map((p) => p.code);
  const medicines = medicineRows.map((m) => ({ id: m.id, name: m.name, strength: m.strength, unit: m.unit, category: m.category?.name ?? null }));

  // Sales lines with their provenance (demo history vs real POS sales).
  const lines = await readAll(() =>
    db.from("sale_items")
      .select("pharmacy_id,medicine_id,quantity,sold_at,sale:sales!inner(source)")
      .in("pharmacy_id", pharmacies.map((p) => p.id))
      .in("sale.source", provenance)
      .order("sold_at")
  );
  const movements = await readAll(() =>
    db.from("stock_movements")
      .select("pharmacy_id,medicine_id,inventory_id,on_hand_after,created_at,entry_no")
      .in("pharmacy_id", pharmacies.map((p) => p.id))
      .order("created_at").order("entry_no")
  );

  const group = (rows) => {
    const map = new Map();
    for (const r of rows) {
      const key = `${r.pharmacy_id}|${r.medicine_id}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(r);
    }
    return map;
  };
  const linesBySeries = group(lines);
  const movesBySeries = group(movements);

  const series = [];
  const skippedSeries = [];
  for (const [key, seriesLines] of linesBySeries) {
    const [pharmacyId, medicineId] = key.split("|");
    // Every series of a pharmacy spans the pharmacy's whole sales period, so a
    // medicine that did not sell on a day counts as zero that day.
    const pharmacyDays = lines.filter((l) => l.pharmacy_id === pharmacyId).map((l) => localDay(l.sold_at));
    const start = pharmacyDays[0];
    const end = pharmacyDays.at(-1);
    const sources = [...new Set(seriesLines.map((l) => l.sale.source))];
    const daily = buildDailySeries(seriesLines, endOfDayOnHand(movesBySeries.get(key) ?? []), { start, end });
    const entry = { pharmacy_id: pharmacyId, medicine_id: medicineId,
      provenance: sources.length === 1 ? sources[0] : "mixed", ...daily };
    if (daily.qty.length < minDays) skippedSeries.push({ pharmacy_id: pharmacyId, medicine_id: medicineId, days: daily.qty.length });
    else series.push(entry);
  }

  const events = await loadEvents(db, { pharmacies, country, topicOf, referenceImpacts });

  const dates = series.flatMap((s) => [s.start, s.end]).sort();
  return {
    generated_at: new Date().toISOString(),
    history_start: dates[0] ?? null,
    history_end: dates.at(-1) ?? null,
    provenance: [...new Set(series.map((s) => s.provenance))],
    pharmacies,
    medicines: medicines.filter((m) => series.some((s) => s.medicine_id === m.id)),
    series,
    events,
    skipped: { pharmacies_without_district: skippedPharmacies, short_series: skippedSeries, min_days: minDays },
  };
}

// Component 1 events that cover at least one pharmacy. known_at is the first
// publication date of a linked article: a forecast made on day D may only use
// events known by D.
async function loadEvents(db, { pharmacies, country, topicOf, referenceImpacts }) {
  const rows = await readAll(() =>
    db.from("events")
      .select("id,title,event_type,started_at,ended_at,analysis,disease:diseases(name),locations:event_locations(location_id)")
      .like("dedupe_key", "nlp:%")
      .order("started_at")
  );
  const articles = await readAll(() =>
    db.from("event_articles").select("event_id,published_at,fetched_at").not("event_id", "is", null)
  );
  const firstSeen = new Map();
  const reports = new Map();
  for (const a of articles) {
    const seen = a.published_at ?? a.fetched_at;
    if (!firstSeen.has(a.event_id) || seen < firstSeen.get(a.event_id)) firstSeen.set(a.event_id, seen);
    reports.set(a.event_id, (reports.get(a.event_id) ?? 0) + 1);
  }

  const events = [];
  for (const e of rows) {
    const ids = new Set((e.locations ?? []).map((l) => l.location_id));
    const coverage = {};
    for (const p of pharmacies) {
      const scope = coverageFor(ids, p, country?.id);
      if (scope) coverage[p.id] = scope;
    }
    if (!Object.keys(coverage).length) continue;
    const topic = topicOf(e);
    const impacts = referenceImpacts(topic.subject);
    events.push({
      id: e.id,
      title: e.title,
      event_type: e.event_type,
      subject: topic.subject,
      label: topic.label,
      started_at: e.started_at,
      known_at: firstSeen.has(e.id) ? localDay(firstSeen.get(e.id)) : e.started_at,
      reports: reports.get(e.id) ?? 0,
      increase_categories: impacts.filter((i) => i.direction === "increase").map((i) => i.category),
      coverage,
    });
  }
  return events;
}

module.exports = { loadDataset, buildDailySeries, endOfDayOnHand, coverageFor, localDay, addDays, dayDiff, readAll };
