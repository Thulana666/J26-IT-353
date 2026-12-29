const test = require("node:test");
const assert = require("node:assert/strict");
const { fingerprintOf } = require("../../src/forecasting/run");

const data = (qty) => ({
  generated_at: new Date().toISOString(),
  history_start: "2026-04-13",
  history_end: "2026-10-09",
  series: [{ pharmacy_id: "p", medicine_id: "m", qty, stockout: [false, false] }],
  events: [{ event_id: "e", started_at: "2026-10-01" }],
  pharmacies: [{ id: "p", district_id: "d" }],
  medicines: [{ id: "m" }],
});

test("same sales, events and model give the same fingerprint, whatever the export time", () => {
  const a = data([1, 2]);
  const b = { ...data([1, 2]), generated_at: "2030-01-01T00:00:00Z" };
  assert.equal(fingerprintOf(a, "v1", 30), fingerprintOf(b, "v1", 30));
});

test("new sales, another model or another horizon give a new fingerprint", () => {
  const base = fingerprintOf(data([1, 2]), "v1", 30);
  assert.notEqual(fingerprintOf(data([1, 3]), "v1", 30), base);
  assert.notEqual(fingerprintOf(data([1, 2]), "v2", 30), base);
  assert.notEqual(fingerprintOf(data([1, 2]), "v1", 14), base);
});
