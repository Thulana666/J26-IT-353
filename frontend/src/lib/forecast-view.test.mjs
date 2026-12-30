// node --test src/lib/forecast-view.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import geo from "./geo/sri-lanka-districts.json" with { type: "json" };
import { DISTRICTS } from "./event-intel.js";
import { buildDemandView, mapLevel, neighbourMap, stockCover, viewFor } from "./forecast-view.js";

test("the view follows the stored role, never a guess", () => {
  assert.equal(viewFor({ state: "platform", platformRole: "main_admin" }), "admin");
  assert.equal(viewFor({ state: "active", organization: { type: "pharmacy" } }), "pharmacy");
  assert.equal(viewFor({ state: "active", organization: { type: "warehouse" } }), "warehouse");
  assert.equal(viewFor({ state: "pending", organization: { type: "pharmacy" } }), null);
  assert.equal(viewFor(null), null);
});

test("neighbours are the districts that share a border", () => {
  const neighbours = neighbourMap(geo.features);
  assert.deepEqual(neighbours.get("Colombo"), ["Gampaha", "Kalutara", "Kegalle", "Ratnapura"]);
  assert.deepEqual(neighbours.get("Jaffna"), ["Kilinochchi", "Mullaitivu"]);
  for (const [name, list] of neighbours) for (const other of list) assert.ok(neighbours.get(other).includes(name), `${name}-${other}`);
});

// Minimal topics in the shape of lib/event-intel.js buildTopics.
const affected = (name, count = 1) => ({ name, count, warningOnly: false, reason: { text: `${name} affected`, report: null } });
const topic = (key, subject, districts) => ({
  key,
  label: key,
  subject,
  isDisease: subject === "dengue",
  eventIds: [`${key}-id`],
  reports: [{ title: key, url: null, publishedAt: "2026-12-01T00:00:00Z" }],
  affected: districts.map((d) => affected(d)),
});
const topics = [
  topic("Dengue", "dengue", ["Colombo", "Gampaha"]),
  topic("Floods", "flood", ["Jaffna"]),
  topic("Heatwave", "heatwave", []),
];

test("national view: every district, medicines ranked by how widely they are reported", () => {
  const view = buildDemandView({ topics });
  assert.equal(view.districts.length, DISTRICTS.length);
  assert.equal(view.summary.districtsWithEvents, 3);
  assert.equal(view.medicines[0].short, "ORS"); // dengue + flood + heatwave
  assert.deepEqual(view.medicines[0].districts, ["Colombo", "Gampaha", "Jaffna"]);
  assert.ok(view.medicines.every((m) => m.series.length === 0), "no forecast is invented");
});

test("local view keeps the home district, its neighbours and unlocated reports only", () => {
  const view = buildDemandView({ topics, scope: { type: "local", home: "Colombo", nearby: ["Gampaha", "Kalutara"] } });
  assert.deepEqual(view.events.map((e) => e.key), ["Dengue", "Heatwave"]);
  assert.equal(view.summary.homeEvents, 1);
  assert.equal(view.summary.nearbyWithEvents, 1);
  const jaffna = view.districts.find((d) => d.name === "Jaffna");
  assert.equal(jaffna.inArea, false);
  assert.equal(mapLevel(jaffna, null), "none");
  assert.equal(mapLevel(view.districts.find((d) => d.name === "Colombo"), null), "single");
});

test("forecasts are linked only by stored category and district", () => {
  const groups = [{ key: "p|m", category: "Oral rehydration salts", district: "Colombo" }];
  const view = buildDemandView({ topics, groups });
  assert.deepEqual(view.medicines.find((m) => m.short === "ORS").series, ["p|m"]);
  assert.deepEqual(view.medicines.find((m) => m.short === "Paracetamol").series, []);
  assert.deepEqual(view.districts.find((d) => d.name === "Colombo").series, ["p|m"]);
});

test("stock cover needs a stock record and an expected sale", () => {
  assert.equal(stockCover(30, 70, 14), 6);
  assert.equal(stockCover(undefined, 70, 14), null);
  assert.equal(stockCover(30, 0, 14), null);
});

test("new this week counts only reports of the last 7 days", () => {
  const dengue = {
    ...topic("Dengue", "dengue", ["Colombo"]),
    reports: ["2026-12-29T08:00:00Z", "2026-12-24T08:00:00Z", "2026-12-20T08:00:00Z"].map((publishedAt) => ({ title: "Dengue", url: null, publishedAt })),
  };
  const view = buildDemandView({ topics: [dengue], now: Date.parse("2026-12-30T08:00:00Z") });
  assert.equal(view.events[0].reports, 3);
  assert.equal(view.events[0].newThisWeek, 2);
});
