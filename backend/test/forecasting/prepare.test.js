const test = require("node:test");
const assert = require("node:assert/strict");
const { buildDailySeries, coverageFor, endOfDayOnHand, localDay } = require("../../src/forecasting/prepare");

test("sales are counted on the Sri Lankan local day", () => {
  // 20:00 UTC is 01:30 the next day in Sri Lanka
  assert.equal(localDay("2026-05-01T20:00:00Z"), "2026-05-02");
  assert.equal(localDay("2026-05-01T10:00:00Z"), "2026-05-01");
});

test("daily series fill missing days with zero and flag stock-out days", () => {
  const lines = [
    { sold_at: "2026-05-01T04:00:00Z", quantity: 3 },
    { sold_at: "2026-05-01T09:00:00Z", quantity: 2 },
    { sold_at: "2026-05-03T04:00:00Z", quantity: 4 },
  ];
  const stock = endOfDayOnHand([
    { inventory_id: "a", on_hand_after: 5, created_at: "2026-05-01T04:00:00Z" },
    { inventory_id: "a", on_hand_after: 0, created_at: "2026-05-02T04:00:00Z" },
    { inventory_id: "b", on_hand_after: 10, created_at: "2026-05-03T03:00:00Z" },
  ]);
  const s = buildDailySeries(lines, stock, { start: "2026-05-01", end: "2026-05-04" });
  assert.deepEqual(s.qty, [5, 0, 4, 0]);
  // day 2 ends with nothing on hand: its zero is "could not sell", not "no demand"
  assert.deepEqual(s.stockout, [false, true, false, false]);
});

test("stock is summed over batches before deciding a stock-out", () => {
  const stock = endOfDayOnHand([
    { inventory_id: "a", on_hand_after: 0, created_at: "2026-05-01T04:00:00Z" },
    { inventory_id: "b", on_hand_after: 3, created_at: "2026-05-01T03:00:00Z" },
  ]);
  assert.equal(stock.get("2026-05-01"), 3);
});

test("an event covers a pharmacy by district, then province, then a national report", () => {
  const pharmacy = { district_id: "colombo", province_id: "western" };
  assert.equal(coverageFor(new Set(["colombo", "western"]), pharmacy, "lk"), "district");
  assert.equal(coverageFor(new Set(["western"]), pharmacy, "lk"), "province");
  assert.equal(coverageFor(new Set(["lk"]), pharmacy, "lk"), "national");
  assert.equal(coverageFor(new Set(["india"]), pharmacy, "lk"), null);
});
