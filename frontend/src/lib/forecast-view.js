// Event Forecasts page model: which view a user gets, and the events, medicines
// and districts it shows. No Next.js imports here so the tests can run with
// plain node.
//
// What the page may say, and from where:
// - Where an event is: districts that a report sentence says are affected
//   (lib/event-intel.js). Read automatically from news, not verified.
// - Which medicines: impacts stored for the event, otherwise the hand-written
//   reference map (lib/event-medicine-map.js). Possible, not measured.
// - How much: only demand_forecasts rows the user may read. Experimental
//   while trained on synthetic sales.
// Nothing here turns the number of reports into incidence or demand.

import { DISTRICTS, EVENT_LEVELS, LEVELS, eventLevelOf, levelOf } from "./event-intel.js";
import { deliveryNote, referenceImpacts, shortName } from "./event-medicine-map.js";

// Which audience the page is built for. Platform admins in Pharmacy or Warehouse
// mode are "active" members of the test organization and get that view.
export function viewFor(access) {
  if (access?.state === "platform" && access.platformRole === "main_admin") return "admin";
  if (access?.state !== "active") return null;
  if (access.organization?.type === "pharmacy") return "pharmacy";
  if (access.organization?.type === "warehouse") return "warehouse";
  return null;
}

// Districts sharing a border: their outlines share at least two points.
// features: lib/geo/sri-lanka-districts.json (passed in, so this file has no
// JSON import).
export function neighbourMap(features) {
  const points = features.map((f) => ({
    name: f.properties.name,
    keys: new Set(f.geometry.coordinates.flat(2).map(([lon, lat]) => `${lon.toFixed(3)},${lat.toFixed(3)}`)),
  }));
  return new Map(
    points.map((a) => [
      a.name,
      points
        .filter((b) => b !== a && [...b.keys].filter((k) => a.keys.has(k)).length >= 2)
        .map((b) => b.name)
        .sort(),
    ])
  );
}

export const FORECAST_HORIZONS = [7, 14, 30];

// Stored impacts replace the reference list, as on Event Overview. Only
// increases are ranked: no change needs no action, and no event in the
// reference map lowers demand.
export function increasesOf(topic, impacts = []) {
  const stored = impacts.filter((i) => topic.eventIds.includes(i.eventId));
  const source = stored.length > 0 ? "stored" : "reference";
  return (stored.length > 0 ? stored : referenceImpacts(topic.subject))
    .filter((i) => i.direction === "increase")
    .filter((i, index, all) => all.findIndex((other) => other.category === i.category) === index)
    .map((i) => ({ category: i.category, short: shortName(i.category), why: i.why ?? null, source }));
}

const reportOf = (r) => (r ? { title: r.title, url: r.url, source: r.source, publishedAt: r.publishedAt } : null);

const WEEK = 7 * 86_400_000;

// scope: { type: "national" } or { type: "local", home, nearby: [...] }.
// groups: forecast series the user may read (lib/forecasts.js groupForecasts).
// now: the time "new this week" is counted back from.
export function buildDemandView({ topics, impacts = [], groups = [], scope = { type: "national" }, now = Date.now() }) {
  const local = scope.type === "local";
  const area = local ? new Set([scope.home, ...scope.nearby]) : new Set(DISTRICTS);

  const events = topics
    .map((topic) => {
      const districts = topic.affected
        .filter((d) => area.has(d.name))
        .map((d) => ({
          name: d.name,
          reports: d.count,
          warningOnly: d.warningOnly,
          reason: d.reason?.text ?? null,
          report: reportOf(d.reason?.report),
        }));
      return {
        key: topic.key,
        label: topic.label,
        isDisease: topic.isDisease,
        eventIds: topic.eventIds,
        reports: topic.reports.length,
        // Reports published in the last 7 days: what changed since last week.
        newThisWeek: topic.reports.filter((r) => now - Date.parse(r.publishedAt) <= WEEK).length,
        latest: reportOf(topic.reports[0]),
        located: topic.affected.length > 0,
        districtsTotal: topic.affected.length,
        districts,
        medicines: increasesOf(topic, impacts),
        delivery: topic.affected.length > 0 ? deliveryNote(topic.subject) : null,
      };
    })
    // Local view: events in the area, plus reports that name no district (they
    // could concern anywhere, and the forecast model counts them nationally).
    .filter((e) => !local || e.districts.length > 0 || !e.located);

  const seriesFor = (category, district) =>
    groups.filter((g) => g.category === category && (!district || g.district === district)).map((g) => g.key);

  const byCategory = new Map();
  for (const event of events) {
    for (const m of event.medicines) {
      if (!byCategory.has(m.category)) byCategory.set(m.category, { category: m.category, short: m.short, events: [], districts: new Set() });
      const entry = byCategory.get(m.category);
      entry.events.push({ key: event.key, label: event.label, why: m.why, source: m.source, located: event.located });
      event.districts.forEach((d) => entry.districts.add(d.name));
    }
  }
  const medicines = [...byCategory.values()]
    .map((m) => ({ ...m, districts: [...m.districts].sort(), series: seriesFor(m.category) }))
    // Most districts first, then most events: how widely it is reported, not how much is needed.
    .sort((a, b) => b.districts.length - a.districts.length || b.events.length - a.events.length || a.short.localeCompare(b.short));

  const districts = DISTRICTS.map((name) => {
    const here = events.filter((e) => e.districts.some((d) => d.name === name));
    return {
      name,
      inArea: area.has(name),
      home: local && name === scope.home,
      events: here.map((e) => ({ key: e.key, ...e.districts.find((d) => d.name === name), label: e.label })),
      medicines: [...new Set(here.flatMap((e) => e.medicines.map((m) => m.short)))],
      series: groups.filter((g) => g.district === name).map((g) => g.key),
    };
  });

  return {
    events,
    medicines,
    districts,
    summary: {
      districtsWithEvents: districts.filter((d) => d.events.length > 0).length,
      nearbyWithEvents: local ? districts.filter((d) => !d.home && d.inArea && d.events.length > 0).length : null,
      homeEvents: local ? (districts.find((d) => d.home)?.events.length ?? 0) : null,
      medicines: medicines.length,
      events: events.length,
    },
  };
}

// Map colour of a district: with one event chosen, its number of reports
// there; otherwise the number of events. Outside the user's area: neutral.
export function mapLevel(district, eventKey) {
  if (!district.inArea) return "none";
  if (eventKey) return levelOf(district.events.find((e) => e.key === eventKey)?.reports ?? 0);
  return eventLevelOf(district.events.length);
}
export const legendFor = (eventKey) => (eventKey ? LEVELS : EVENT_LEVELS);

// How long the available stock lasts at the forecast's normal daily rate.
// Null when there is no stock record or no expected sale.
export function stockCover(available, normalTotal, days) {
  if (available === null || available === undefined || !(normalTotal > 0) || !(days > 0)) return null;
  return Math.floor(available / (normalTotal / days));
}
