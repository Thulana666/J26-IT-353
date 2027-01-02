// node --test src/lib/forecasts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { byDistrict, groupForecasts, totalsFor } from "./forecasts.js";

const row = (day, normal, aware, extra = {}) => ({
  pharmacy_id: "p1",
  medicine_id: "m1",
  forecast_date: `2026-10-${String(9 + day).padStart(2, "0")}`,
  horizon_day: day,
  normal_qty: normal,
  event_aware_qty: aware,
  lower_qty: aware * 0.8,
  upper_qty: aware * 1.2,
  pharmacy: { name: "SAMPLE Colombo" },
  medicine: { name: "Paracetamol", strength: "500 mg", unit: "pack", category: { name: "Antipyretics and analgesics" } },
  location: { name: "Colombo" },
  explanation: [],
  ...extra,
});

test("totals cover only the first N forecast days", () => {
  const days = [1, 2, 3].map((d) => ({ horizonDay: d, normal: 10, eventAware: 12, lower: 9, upper: 14 }));
  const t = totalsFor(days, 2);
  assert.equal(t.normal, 20);
  assert.equal(t.eventAware, 24);
  assert.ok(Math.abs(t.change - 0.2) < 1e-9);
});

test("a series is 'raised' only when event-aware is at least 10% above normal over 14 days", () => {
  const rows = Array.from({ length: 14 }, (_, i) => row(i + 1, 10, 11));
  assert.equal(groupForecasts(rows)[0].raised, true);
  const flat = Array.from({ length: 14 }, (_, i) => row(i + 1, 10, 10.5));
  assert.equal(groupForecasts(flat)[0].raised, false);
});

test("an event linked to the medicine wins over the same event without a link", () => {
  const rows = [
    row(1, 10, 10, { explanation: [{ event_id: "e1", subject: "dengue", scope: "national", mapped_increase: false }] }),
    row(2, 10, 10, { explanation: [{ event_id: "e1", subject: "dengue", scope: "national", mapped_increase: true }] }),
  ];
  const [g] = groupForecasts(rows, new Map([["e1", { title: "Dengue in Colombo", started_at: "2026-09-07" }]]));
  assert.equal(g.events.length, 1);
  assert.equal(g.mappedEvents[0].title, "Dengue in Colombo");
});

test("district totals add up the series of that district", () => {
  const rows = [row(1, 10, 12), { ...row(1, 5, 5), medicine_id: "m2" }];
  const [d] = byDistrict(groupForecasts(rows));
  assert.equal(d.district, "Colombo");
  assert.equal(d.medicines, 2);
  assert.equal(d.normal, 15);
  assert.equal(d.eventAware, 17);
});
