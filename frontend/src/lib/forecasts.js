// Shapes stored forecast rows (demand_forecasts) for the Event Forecasts page.
// No Next.js imports here so the tests can run with plain node.

export const PROVENANCE_LABELS = {
  synthetic_seed: "Synthetic demo data",
  pos: "Real pharmacy sales",
  mixed: "Mixed real and synthetic data",
};

// A forecast counts as "event-raised" when the event-aware total is at least
// this much above the normal total over the same days.
export const RAISED_THRESHOLD = 0.1;

const sum = (rows, key) => rows.reduce((total, r) => total + Number(r[key] ?? 0), 0);

export function totalsFor(days, horizon) {
  const window = days.filter((d) => d.horizonDay <= horizon);
  const normal = sum(window, "normal");
  const eventAware = sum(window, "eventAware");
  return {
    normal,
    eventAware,
    lower: sum(window, "lower"),
    upper: sum(window, "upper"),
    change: normal > 0 ? (eventAware - normal) / normal : null,
  };
}

// rows: demand_forecasts joined with pharmacy, medicine and location names.
export function groupForecasts(rows, eventsById = new Map()) {
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.pharmacy_id}|${r.medicine_id}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        pharmacyId: r.pharmacy_id,
        pharmacy: r.pharmacy?.name ?? r.pharmacy?.code ?? "Unknown pharmacy",
        medicineId: r.medicine_id,
        medicine: [r.medicine?.name, r.medicine?.strength].filter(Boolean).join(" ") || "Unknown medicine",
        // Pharmacy sales and forecasts are in dispensing units, not warehouse packs.
        unit: r.medicine?.dispensing_unit ?? r.medicine?.unit ?? "units",
        category: r.medicine?.category?.name ?? null,
        district: r.location?.name ?? null,
        days: [],
        events: new Map(),
      });
    }
    const g = groups.get(key);
    g.days.push({
      date: r.forecast_date,
      horizonDay: r.horizon_day,
      normal: Number(r.normal_qty),
      eventAware: r.event_aware_qty === null ? null : Number(r.event_aware_qty),
      lower: r.lower_qty === null ? null : Number(r.lower_qty),
      upper: r.upper_qty === null ? null : Number(r.upper_qty),
    });
    for (const e of r.explanation ?? []) {
      const prev = g.events.get(e.event_id);
      if (!prev || (e.mapped_increase && !prev.mappedIncrease)) {
        const ev = eventsById.get(e.event_id);
        g.events.set(e.event_id, {
          id: e.event_id,
          title: ev?.title ?? e.subject,
          startedAt: ev?.started_at ?? null,
          subject: e.subject,
          scope: e.scope,
          mappedIncrease: Boolean(e.mapped_increase),
        });
      }
    }
  }
  return [...groups.values()].map((g) => {
    g.days.sort((a, b) => a.date.localeCompare(b.date));
    const events = [...g.events.values()].sort((a, b) => Number(b.mappedIncrease) - Number(a.mappedIncrease));
    const week2 = totalsFor(g.days, 14);
    return {
      ...g,
      events,
      mappedEvents: events.filter((e) => e.mappedIncrease),
      totals: { 7: totalsFor(g.days, 7), 14: week2, 30: totalsFor(g.days, 30) },
      raised: week2.change !== null && week2.change >= RAISED_THRESHOLD,
    };
  });
}

// Totals per district over the first `horizon` days.
export function byDistrict(groups, horizon = 14) {
  const out = new Map();
  for (const g of groups) {
    const name = g.district ?? "District not set";
    const d = out.get(name) ?? { district: name, medicines: 0, normal: 0, eventAware: 0, raised: 0, events: new Set() };
    const t = g.totals[horizon];
    d.medicines += 1;
    d.normal += t.normal;
    d.eventAware += t.eventAware;
    if (g.raised) d.raised += 1;
    g.mappedEvents.forEach((e) => d.events.add(e.id));
    out.set(name, d);
  }
  return [...out.values()]
    .map((d) => ({ ...d, events: d.events.size, change: d.normal > 0 ? (d.eventAware - d.normal) / d.normal : null }))
    .sort((a, b) => a.district.localeCompare(b.district));
}
