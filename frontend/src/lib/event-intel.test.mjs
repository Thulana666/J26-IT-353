// node --test src/lib/event-intel.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DISTRICTS, buildAreas, buildTopics, describeTopic, eventLevelOf, findEvidence, levelOf, parseCaseReport, toEvents, toReports } from "./event-intel.js";
import { deliveryNote, referenceImpacts, shortName } from "./event-medicine-map.js";

const now = Date.parse("2026-12-16T00:00:00Z");
const ago = (days) => new Date(now - days * 86_400_000).toISOString();
const place = (name) => ({ name, type: "district", matched: name });
const article = (id, event_id, days, places = [], content = null) => ({
  id, event_id, title: `Report ${id}`, url: null, published_at: ago(days), content,
  places: [{ name: "Sri Lanka", type: "country" }, ...places.map(place)],
});
const events = toEvents([
  { id: "d1", severity: null, analysis: { category: "public_health", diseases: ["dengue"], hazard: null } },
  { id: "d2", severity: null, analysis: { category: "public_health", diseases: ["dengue"], hazard: null } },
  { id: "f1", severity: "high", analysis: { category: "natural_disaster", diseases: [], hazard: "flood" } },
  { id: "l1", severity: null, analysis: { category: "natural_disaster", diseases: [], hazard: "landslide" } },
]);
const topicsOf = (rows, days = 90) => buildTopics({ events, reports: toReports(rows, events) }, { days, now });
const affected = (topic) => topic.affected.map((d) => `${d.name}:${d.count}`);

const WEEKLY = "During the 48 th week, 2395 suspected dengue cases were reported across all 26 districts/regions. The Western Province accounted for 44.7% of total cases, with the Colombo Municipal Council (CMC) contributing 6.8%, the rest of Colombo District 18.5%, Gampaha District 15.2%, and Kalutara District 4.3%. Outside the Western Province, notable case contributions were reported from Kandy (13.6%), Kalmunai (6.1%), Nuwara Eliya (2%) and Batticaloa (2.5%) (see Table 1).";

test("events are ordered by reports, whatever their type", () => {
  const flood = [article("a", "f1", 2), article("b", "f1", 3)];
  const dengue = [article("c", "d1", 1)];
  assert.deepEqual(topicsOf([...dengue, ...flood]).map((t) => t.label), ["Flooding", "Dengue"]);
  const more = [article("d", "d2", 4), article("e", "d1", 5)];
  assert.deepEqual(topicsOf([...dengue, ...more, ...flood]).map((t) => [t.label, t.reports.length]), [["Dengue", 3], ["Flooding", 2]]);
  assert.equal(topicsOf(flood)[0].severity, "high");
  assert.deepEqual(topicsOf([]), []);
});

test("a district counts only when a sentence says the event affects it", () => {
  const evidence = (text, names, isDisease = false) =>
    Object.keys(findEvidence({ title: "Sri Lanka update", text, places: names.map(place), isDisease }));
  assert.deepEqual(evidence("Floods displaced 300 families in Kandy. The embassy in Colombo sent aid to affected people.", ["Kandy", "Colombo"]), ["Kandy"]);
  assert.deepEqual(evidence("Colombo, 17 December 2025 – An appeal was launched for people affected by the cyclone.", ["Colombo"]), []);
  assert.deepEqual(evidence("Meetings are now held in Colombo and affected districts.", ["Colombo"]), []);
  assert.deepEqual(evidence("Cases rose in Galle. Heavy rain is expected in Jaffna.", ["Galle", "Jaffna"], true), ["Galle"]);
  assert.deepEqual(evidence(null, ["Galle"]), []);
});

test("each event has its own map, and bare mentions stay neutral", () => {
  const [flood, dengue] = topicsOf([
    article("a", "f1", 2, ["Kandy", "Colombo"], "Floods damaged 40 homes in Kandy. A workshop was held in Colombo."),
    article("b", "f1", 3),
    article("c", "d1", 1, ["Colombo"], "Most dengue cases were reported in Colombo."),
  ]);
  assert.deepEqual([affected(flood), affected(dengue)], [["Kandy:1"], ["Colombo:1"]]);
  const colombo = flood.districts.find((d) => d.name === "Colombo");
  assert.deepEqual([colombo.level, colombo.mentions], ["none", 1]);
  assert.match(describeTopic(flood), /^1 report describes effects in 1 district\./);
});

test("areas list each district's own events, most reports first", () => {
  const areas = buildAreas(topicsOf([
    article("a", "d1", 1, ["Colombo", "Kandy"], "Dengue cases rose in Colombo and Kandy."),
    article("b", "d1", 2, ["Colombo"], "Dengue cases rose in Colombo."),
    article("c", "f1", 2, ["Kandy"], "Floods damaged 40 homes in Kandy."),
    article("d", "f1", 2, ["Galle"], "An office opened in Galle."),
    article("e", "d1", 3, ["Colombo"], "Dengue cases rose in Colombo."),
  ]));
  assert.deepEqual(areas.map((a) => [a.name, a.entries.map((e) => e.topic.label)]), [["Colombo", ["Dengue"]], ["Kandy", ["Dengue", "Flooding"]]]);
  assert.deepEqual([0, 1, 2, 4].map(eventLevelOf), ["none", "single", "often", "many"]);
});

test("warnings are not described as damage", () => {
  const [topic] = topicsOf([article("a", "l1", 2, ["Badulla", "Kegalle"], "Landslide warnings have been issued for Badulla and Kegalle.")]);
  assert.ok(topic.affected.every((d) => d.warningOnly));
  assert.match(describeTopic(topic), /^1 report carries warnings for 2 districts\. No actual damage/);
});

test("without a located report no district is coloured", () => {
  const [topic] = topicsOf([article("a", "d2", 2)]);
  assert.deepEqual([topic.affected, topic.located], [[], 0]);
  assert.match(describeTopic(topic), /does not say which districts/);
});

test("the period limits reports", () => {
  const rows = [article("a", "d1", 5), article("b", "f1", 200)];
  assert.deepEqual([topicsOf(rows, 30).length, topicsOf(rows, 365).length], [1, 2]);
});

test("published case shares are read from weekly updates and order equal districts", () => {
  assert.deepEqual(parseCaseReport(WEEKLY), {
    shares: { Colombo: 25.3, Gampaha: 15.2, Kalutara: 4.3, Kandy: 13.6, "Nuwara Eliya": 2, Batticaloa: 2.5 },
    cases: 2395,
  });
  assert.equal(parseCaseReport("Kandy (13.6%) of homes were flooded"), null);
  assert.equal(parseCaseReport(`${WEEKLY} ${WEEKLY}`), null); // several weeks in one report
  const [topic] = topicsOf([article("w", "d1", 2, ["Batticaloa", "Colombo", "Kandy"], WEEKLY)]);
  assert.deepEqual(topic.affected.map((d) => [d.name, d.reason.caseShare]), [["Colombo", 25.3], ["Kandy", 13.6], ["Batticaloa", 2.5]]);
});

test("levels and medicine mapping", () => {
  assert.deepEqual([0, 1, 2, 5, 10].map(levelOf), ["none", "single", "several", "often", "many"]);
  assert.notDeepEqual(referenceImpacts("flood"), referenceImpacts("dengue"));
  assert.deepEqual([shortName("Oral rehydration salts"), shortName("Antivirals")], ["ORS", "Antivirals"]);
  assert.deepEqual([referenceImpacts("geopolitical_trade"), deliveryNote("dengue")], [[], null]);
});

test("the map has exactly the districts the pipeline names", () => {
  const map = JSON.parse(readFileSync(new URL("./geo/sri-lanka-districts.json", import.meta.url), "utf8"));
  assert.deepEqual(map.features.map((f) => f.properties.name).sort(), [...DISTRICTS].sort());
});
