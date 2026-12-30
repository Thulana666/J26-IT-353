// Demand forecasting endpoints. Only the Next.js server calls these (with
// INGESTION_API_KEY), never the browser. The dashboard reads stored forecasts
// directly from Supabase under RLS.

const express = require("express");
const supabase = require("../config/supabase");
const { isAuthorized } = require("../ingestion/auth");
const { ForecastUnavailable, callAi, runForecast } = require("./run");
const { addDays, buildDailySeries, dayDiff, endOfDayOnHand, localDay, readAll } = require("./prepare");
const { MIN_PHARMACIES, summarise } = require("./summary");

const router = express.Router();

router.use((req, res, next) => {
  if (!process.env.INGESTION_API_KEY?.trim()) {
    return res.status(503).json({ error: "INGESTION_API_KEY is not set on the backend" });
  }
  if (!isAuthorized(req.get("x-ingestion-key"))) return res.status(401).json({ error: "Unauthorized" });
  next();
});

const fail = (res, err) => {
  if (err instanceof ForecastUnavailable) return res.status(503).json({ error: err.message });
  return res.status(err.status ?? 500).json({ error: err.message });
};

// POST /api/forecasting/run  { horizonDays?, triggeredBy? }  -> new run summary
router.post("/run", async (req, res) => {
  const horizonDays = Number(req.body?.horizonDays ?? 30);
  if (!Number.isInteger(horizonDays) || horizonDays < 1 || horizonDays > 30) {
    return res.status(400).json({ error: "horizonDays must be an integer from 1 to 30" });
  }
  try {
    res.json(await runForecast(supabase, { horizonDays, triggeredBy: req.body?.triggeredBy ?? null }));
  } catch (err) {
    console.error(`[forecasting] run failed: ${err.message}`);
    fail(res, err);
  }
});

// GET /api/forecasting/status -> installed model and the latest runs
router.get("/status", async (_req, res) => {
  let model = null;
  try {
    model = await callAi("/demand-forecast/status");
  } catch (err) {
    model = { status: "unavailable", message: err.message };
  }
  const { data, error } = await supabase.from("forecast_runs")
    .select("id,status,model_version,data_provenance,history_start,history_end,horizon_days,series_count,started_at,finished_at,error_message")
    .order("started_at", { ascending: false }).limit(5);
  if (error) return fail(res, error);
  res.json({ model, runs: data });
});

// GET /api/forecasting/runs/:id -> one run with its evaluation and forecasts
router.get("/runs/:id", async (req, res) => {
  const { data: run, error } = await supabase.from("forecast_runs").select("*").eq("id", req.params.id).maybeSingle();
  if (error) return fail(res, error);
  if (!run) return res.status(404).json({ error: "Run not found" });
  const { data: forecasts, error: fErr } = await supabase.from("demand_forecasts")
    .select("pharmacy_id,medicine_id,location_id,forecast_date,horizon_day,normal_qty,event_aware_qty,lower_qty,upper_qty,related_event_ids,explanation")
    .eq("run_id", run.id).order("forecast_date");
  if (fErr) return fail(res, fErr);
  res.json({ run, forecasts });
});

// GET /api/forecasting/runs/:id/observed?days=56[&pharmacyId=][&medicineId=]
// -> daily units actually sold (and stock-out days) up to the run's
// history_end, for history-vs-forecast charts. The optional ids narrow it to
// one pharmacy or one series; the caller (frontend server action) checks that
// the user may read that pharmacy.
router.get("/runs/:id/observed", async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 56, 7), 180);
  const { data: run, error } = await supabase.from("forecast_runs").select("id,history_end,data_provenance").eq("id", req.params.id).maybeSingle();
  if (error) return fail(res, error);
  if (!run?.history_end) return res.status(404).json({ error: "Run not found" });
  const uuid = /^[0-9a-f-]{36}$/i;
  let pairsQuery = supabase.from("demand_forecasts")
    .select("pharmacy_id,medicine_id").eq("run_id", run.id).eq("horizon_day", 1);
  for (const [param, column] of [["pharmacyId", "pharmacy_id"], ["medicineId", "medicine_id"]]) {
    const value = req.query[param];
    if (value === undefined) continue;
    if (!uuid.test(String(value))) return res.status(400).json({ error: `${param} must be a uuid` });
    pairsQuery = pairsQuery.eq(column, value);
  }
  const { data: pairs, error: pErr } = await pairsQuery;
  if (pErr) return fail(res, pErr);
  const end = run.history_end;
  // Same sales the run was made from (never real and synthetic mixed).
  const sources = run.data_provenance === "mixed" ? ["synthetic_seed", "pos"] : [run.data_provenance];
  const start = addDays(end, -(days - 1));
  try {
    const series = await Promise.all(pairs.map(async ({ pharmacy_id: pharmacyId, medicine_id: medicineId }) => {
      const { data: lines, error: lErr } = await supabase.from("sale_items")
        .select("quantity,sold_at,sale:sales!inner(source)")
        .eq("pharmacy_id", pharmacyId).eq("medicine_id", medicineId).in("sale.source", sources)
        .gte("sold_at", `${addDays(start, -1)}T00:00:00Z`).lte("sold_at", `${addDays(end, 1)}T00:00:00Z`);
      if (lErr) throw lErr;
      const { data: moves, error: mErr } = await supabase.from("stock_movements")
        .select("inventory_id,on_hand_after,created_at,entry_no")
        .eq("pharmacy_id", pharmacyId).eq("medicine_id", medicineId)
        .lte("created_at", `${addDays(end, 1)}T00:00:00Z`).order("created_at").order("entry_no");
      if (mErr) throw mErr;
      const daily = buildDailySeries(lines, endOfDayOnHand(moves), { start, end });
      return { pharmacy_id: pharmacyId, medicine_id: medicineId,
        provenance: [...new Set(lines.map((l) => l.sale.source))], ...daily };
    }));
    res.json({ start, end, series });
  } catch (err) {
    fail(res, err);
  }
});

// GET /api/forecasting/runs/:id/summary -> per medicine, across all
// pharmacies: units sold in the last 7/14/30 days before the forecast and
// units expected in the next 7/14/30 days, with the direction per district.
// District figures are withheld where fewer than MIN_PHARMACIES pharmacies
// sell the medicine (see summary.js). The caller checks the user's role.
router.get("/runs/:id/summary", async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(400).json({ error: "Invalid run id" });
  try {
    const { data: run, error } = await supabase.from("forecast_runs")
      .select("id,status,model_version,data_provenance,history_end,horizon_days").eq("id", req.params.id).maybeSingle();
    if (error) throw error;
    if (!run?.history_end) return res.status(404).json({ error: "Run not found" });

    const forecasts = await readAll(() => supabase.from("demand_forecasts")
      .select("pharmacy_id,medicine_id,location_id,horizon_day,normal_qty,event_aware_qty")
      .eq("run_id", run.id).order("id"));
    const pharmacyIds = [...new Set(forecasts.map((f) => f.pharmacy_id))];
    const medicineIds = [...new Set(forecasts.map((f) => f.medicine_id))];
    const locationIds = [...new Set(forecasts.map((f) => f.location_id).filter(Boolean))];
    if (pharmacyIds.length === 0) return res.json({ run, minPharmacies: MIN_PHARMACIES, medicines: [] });

    const end = run.history_end;
    // Same sales the run was made from (never real and synthetic mixed).
    const sources = run.data_provenance === "mixed" ? ["synthetic_seed", "pos"] : [run.data_provenance];
    const [lines, medicineRows, locationRows] = await Promise.all([
      readAll(() => supabase.from("sale_items")
        .select("id,pharmacy_id,medicine_id,quantity,sold_at,sale:sales!inner(source)")
        .in("pharmacy_id", pharmacyIds).in("medicine_id", medicineIds).in("sale.source", sources)
        .gte("sold_at", `${addDays(end, -31)}T00:00:00Z`).lte("sold_at", `${addDays(end, 1)}T00:00:00Z`)
        .order("id")),
      readAll(() => supabase.from("medicines")
        .select("id,name,strength,unit,dispensing_unit,category:medicine_categories(name)").in("id", medicineIds).order("id")),
      locationIds.length ? readAll(() => supabase.from("locations").select("id,name").in("id", locationIds).order("id")) : [],
    ]);

    const sold = lines
      .map((l) => ({ ...l, daysBeforeEnd: dayDiff(localDay(l.sold_at), end) }))
      .filter((l) => l.daysBeforeEnd >= 0 && l.daysBeforeEnd < 30);
    const medicines = new Map(medicineRows.map((m) => [m.id, {
      name: [m.name, m.strength].filter(Boolean).join(" "),
      // Pharmacy sales and forecasts are in dispensing units, not warehouse packs.
      unit: m.dispensing_unit ?? m.unit ?? "units",
      category: m.category?.name ?? null,
    }]));
    const districts = new Map(locationRows.map((l) => [l.id, l.name]));
    res.json({ run, minPharmacies: MIN_PHARMACIES, medicines: summarise({ forecasts, sold, medicines, districts }) });
  } catch (err) {
    fail(res, err);
  }
});

module.exports = { forecastingRouter: router };
