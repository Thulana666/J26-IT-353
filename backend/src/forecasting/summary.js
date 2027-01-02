// Demand summary across pharmacies, for warehouses (and the admin). Totals per
// medicine: units sold in the last N days before the forecast against the
// units expected in the next N days, plus the direction per district.
//
// Privacy rule: a district figure is only given when at least MIN_PHARMACIES
// pharmacies sell that medicine there. With fewer, only the direction is
// given, so one pharmacy's sales or forecast cannot be read off.

const HORIZONS = [7, 14, 30];
const MIN_PHARMACIES = 2;
// Smaller changes than this are shown as "about the same".
const STEADY_BAND = 0.05;

const directionOf = (change) =>
  change === null ? "unknown" : change >= STEADY_BAND ? "up" : change <= -STEADY_BAND ? "down" : "steady";
const changeOf = (expected, sold) => (sold > 0 ? (expected - sold) / sold : null);
const round = (n) => Math.round(n);

// forecasts: demand_forecasts rows (pharmacy_id, medicine_id, location_id, horizon_day, event_aware_qty, normal_qty)
// sold: [{ pharmacy_id, medicine_id, daysBeforeEnd, quantity }] with daysBeforeEnd 0 = history_end
function summarise({ forecasts, sold, medicines = new Map(), districts = new Map() }) {
  // key "medicine|pharmacy" -> { medicine, pharmacy, district, expected: {7,14,30}, sold: {7,14,30} }
  const series = new Map();
  const seriesOf = (medicineId, pharmacyId) => {
    const key = `${medicineId}|${pharmacyId}`;
    if (!series.has(key)) {
      series.set(key, {
        medicineId,
        pharmacyId,
        districtId: null,
        expected: Object.fromEntries(HORIZONS.map((h) => [h, 0])),
        sold: Object.fromEntries(HORIZONS.map((h) => [h, 0])),
      });
    }
    return series.get(key);
  };

  for (const f of forecasts) {
    const s = seriesOf(f.medicine_id, f.pharmacy_id);
    s.districtId = f.location_id ?? s.districtId;
    // The event-aware forecast where there is one, else the history-only one.
    const qty = Number(f.event_aware_qty ?? f.normal_qty ?? 0);
    for (const h of HORIZONS) if (f.horizon_day <= h) s.expected[h] += qty;
  }
  for (const line of sold) {
    const key = `${line.medicine_id}|${line.pharmacy_id}`;
    if (!series.has(key)) continue; // only series that were forecast
    for (const h of HORIZONS) if (line.daysBeforeEnd < h) series.get(key).sold[h] += Number(line.quantity ?? 0);
  }

  const byMedicine = new Map();
  for (const s of series.values()) {
    if (!byMedicine.has(s.medicineId)) byMedicine.set(s.medicineId, []);
    byMedicine.get(s.medicineId).push(s);
  }

  const result = [...byMedicine.entries()].map(([medicineId, list]) => {
    const info = medicines.get(medicineId) ?? {};
    const totals = (rows, h) => {
      const expected = rows.reduce((t, r) => t + r.expected[h], 0);
      const soldTotal = rows.reduce((t, r) => t + r.sold[h], 0);
      return { expected, sold: soldTotal };
    };

    const perDistrict = new Map();
    for (const s of list) {
      const id = s.districtId ?? "none";
      if (!perDistrict.has(id)) perDistrict.set(id, []);
      perDistrict.get(id).push(s);
    }

    // The same rule nationally: one pharmacy's totals are its own sales.
    const shareable = list.length >= MIN_PHARMACIES;
    return {
      medicineId,
      name: info.name ?? "Unknown medicine",
      unit: info.unit ?? "units",
      category: info.category ?? null,
      pharmacies: list.length,
      shareable,
      horizons: Object.fromEntries(
        HORIZONS.map((h) => {
          const t = totals(list, h);
          const change = changeOf(t.expected, t.sold);
          const figure = shareable ? { expected: round(t.expected), sold: round(t.sold), change } : {};
          return [h, { direction: directionOf(change), ...figure }];
        })
      ),
      districts: [...perDistrict.entries()]
        .map(([id, rows]) => {
          const shareable = rows.length >= MIN_PHARMACIES;
          return {
            name: districts.get(id) ?? "District not set",
            pharmacies: rows.length,
            shareable,
            horizons: Object.fromEntries(
              HORIZONS.map((h) => {
                const t = totals(rows, h);
                const change = changeOf(t.expected, t.sold);
                const figure = shareable ? { expected: round(t.expected), sold: round(t.sold), change } : {};
                return [h, { direction: directionOf(change), ...figure }];
              })
            ),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  });

  return result.sort((a, b) => (b.horizons[14].change ?? -Infinity) - (a.horizons[14].change ?? -Infinity) || a.name.localeCompare(b.name));
}

module.exports = { summarise, HORIZONS, MIN_PHARMACIES, STEADY_BAND };
