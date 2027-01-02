const test = require("node:test");
const assert = require("node:assert/strict");
const { summarise } = require("../../src/forecasting/summary");

// Two pharmacies in Colombo and one in Kandy sell the same medicine.
const forecastRows = (pharmacy, district, perDay) =>
  Array.from({ length: 30 }, (_, i) => ({
    pharmacy_id: pharmacy, medicine_id: "m1", location_id: district,
    horizon_day: i + 1, normal_qty: perDay, event_aware_qty: perDay,
  }));
const soldRows = (pharmacy, perDay) =>
  Array.from({ length: 30 }, (_, i) => ({ pharmacy_id: pharmacy, medicine_id: "m1", daysBeforeEnd: i, quantity: perDay }));

const result = summarise({
  forecasts: [...forecastRows("p1", "col", 12), ...forecastRows("p2", "col", 12), ...forecastRows("p3", "kan", 5)],
  sold: [...soldRows("p1", 10), ...soldRows("p2", 10), ...soldRows("p3", 10)],
  medicines: new Map([["m1", { name: "Paracetamol 500 mg", unit: "strip", category: "Analgesics" }]]),
  districts: new Map([["col", "Colombo"], ["kan", "Kandy"]]),
});

test("totals across pharmacies: sold before, expected after, change and direction", () => {
  const m = result[0];
  assert.equal(m.name, "Paracetamol 500 mg");
  assert.equal(m.pharmacies, 3);
  assert.deepEqual(m.horizons[7], { direction: "steady", expected: 7 * 29, sold: 7 * 30, change: (203 - 210) / 210 });
});

test("a district with two pharmacies shows figures", () => {
  const colombo = result[0].districts.find((d) => d.name === "Colombo");
  assert.equal(colombo.shareable, true);
  assert.equal(colombo.horizons[14].expected, 14 * 24);
  assert.equal(colombo.horizons[14].direction, "up");
});

test("a district with one pharmacy shows the direction only", () => {
  const kandy = result[0].districts.find((d) => d.name === "Kandy");
  assert.equal(kandy.shareable, false);
  assert.deepEqual(kandy.horizons[14], { direction: "down" });
});

test("sales of medicines that were not forecast are ignored", () => {
  const r = summarise({
    forecasts: [...forecastRows("p1", "col", 1), ...forecastRows("p2", "col", 1)],
    sold: [{ pharmacy_id: "p9", medicine_id: "m1", daysBeforeEnd: 0, quantity: 99 }],
  });
  assert.equal(r[0].horizons[7].sold, 0);
  assert.equal(r[0].horizons[7].change, null);
  assert.equal(r[0].horizons[7].direction, "unknown");
});

test("a medicine sold by one pharmacy nationally shows the direction only", () => {
  const r = summarise({ forecasts: forecastRows("p1", "col", 12), sold: soldRows("p1", 10) });
  assert.equal(r[0].shareable, false);
  assert.deepEqual(r[0].horizons[14], { direction: "up" });
});
