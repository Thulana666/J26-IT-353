// One forecast run: read the data, ask the AI service for forecasts, store
// them as a new forecast_runs row with its demand_forecasts. Earlier runs are
// never changed, so forecasts can be compared over time.

const crypto = require("node:crypto");
const { loadDataset } = require("./prepare");

const aiUrl = () => (process.env.AI_SERVICE_URL || "http://localhost:8000").replace(/\/$/, "");
const TIMEOUT_MS = 120_000;
const CHUNK = 500;

class ForecastUnavailable extends Error {}

async function callAi(path, body) {
  let res;
  try {
    res = await fetch(`${aiUrl()}${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ForecastUnavailable("The AI service is not running. Start it, then try again.");
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 501) throw new ForecastUnavailable("No forecasting model is installed (DEMAND_FORECAST_MODEL_DIR).");
  if (!res.ok) throw new Error(json.detail?.message ?? `AI service answered ${res.status}`);
  return json;
}

const provenanceOf = (list) => (list.length === 1 ? list[0] : "mixed");

// Same input and model as a finished run -> same forecasts. Hashes everything
// the model reads (not the export time), so a repeated click does not add an
// identical run; new sales, new events or a new model make a new one.
function fingerprintOf(data, modelVersion, horizonDays) {
  const { series, events, pharmacies, medicines, history_start: start, history_end: end } = data;
  return crypto.createHash("sha256")
    .update(JSON.stringify({ modelVersion, horizonDays, start, end, series, events, pharmacies, medicines }))
    .digest("hex");
}

// A run still "running" after this long was cut off (backend restart or
// crash), so it is marked failed instead of staying "running" for ever.
const STALE_MINUTES = 15;

async function failStaleRuns(db) {
  const before = new Date(Date.now() - STALE_MINUTES * 60_000).toISOString();
  const { error } = await db.from("forecast_runs")
    .update({ status: "failed", error_message: "Interrupted before it finished (backend stopped).", finished_at: new Date().toISOString() })
    .eq("status", "running").lt("started_at", before);
  if (error) throw new Error(error.message);
}

let running = false;

async function runForecast(db, { horizonDays = 30, triggeredBy = null, force = false } = {}) {
  if (running) {
    const err = new Error("A forecast run is already in progress.");
    err.status = 409;
    throw err;
  }
  running = true;
  let runId = null;
  try {
    const model = await callAi("/demand-forecast/status");
    // Real and synthetic sales are never mixed in one series: a few real test
    // sales after the end of the demo history would read as weeks of zero
    // demand. Real POS history is used as soon as it is long enough.
    let data = await loadDataset(db, { provenance: ["pos"] });
    if (!data.series.length) data = await loadDataset(db, { provenance: ["synthetic_seed"] });
    if (!data.series.length) throw new Error("No pharmacy has enough sales history (56 days) in a known district.");

    await failStaleRuns(db);
    const fingerprint = fingerprintOf(data, model.model_version, horizonDays);
    if (!force) {
      const { data: same, error: sameError } = await db.from("forecast_runs")
        .select("id, finished_at").eq("status", "succeeded").eq("evaluation->>dataset_sha256", fingerprint)
        .order("started_at", { ascending: false }).limit(1).maybeSingle();
      if (sameError) throw new Error(sameError.message);
      if (same) {
        return { runId: same.id, unchanged: true, modelVersion: model.model_version, historyEnd: data.history_end,
          notes: "Sales, events and model are unchanged since this run, so no new run was made." };
      }
    }

    const { data: run, error } = await db.from("forecast_runs").insert({
      status: "running",
      model_version: model.model_version,
      data_provenance: provenanceOf(data.provenance),
      includes_events: true,
      history_start: data.history_start,
      history_end: data.history_end,
      horizon_days: horizonDays,
      series_count: data.series.length,
      event_count: data.events.length,
      triggered_by: triggeredBy,
    }).select("id").single();
    if (error) throw new Error(error.message);
    runId = run.id;

    const result = await callAi("/demand-forecast/predict", { dataset: data, horizon_days: horizonDays });
    const district = new Map(data.pharmacies.map((p) => [p.id, p.district_id]));
    const rows = result.forecasts.map((f) => ({
      run_id: runId,
      pharmacy_id: f.pharmacy_id,
      medicine_id: f.medicine_id,
      location_id: district.get(f.pharmacy_id) ?? null,
      forecast_date: f.forecast_date,
      horizon_day: f.horizon_day,
      normal_qty: f.normal_qty,
      event_aware_qty: f.event_aware_qty,
      lower_qty: f.lower_qty,
      upper_qty: f.upper_qty,
      related_event_ids: f.related_events.map((e) => e.event_id),
      explanation: f.related_events,
    }));
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error: insertError } = await db.from("demand_forecasts").insert(rows.slice(i, i + CHUNK));
      if (insertError) throw new Error(insertError.message);
    }

    const notes = [
      data.provenance.includes("synthetic_seed")
        ? "Trained and run on SYNTHETIC demo sales (SAMPLE pharmacies). Not a real-world forecast."
        : null,
      data.skipped.pharmacies_without_district.length
        ? `Skipped pharmacies without a district: ${data.skipped.pharmacies_without_district.join(", ")}.`
        : null,
      data.skipped.short_series.length ? `Skipped ${data.skipped.short_series.length} series with under ${data.skipped.min_days} days of sales.` : null,
    ].filter(Boolean).join(" ");
    const { error: doneError } = await db.from("forecast_runs").update({
      status: "succeeded",
      evaluation: {
        trained_on: model.trained_on,
        results: model.evaluation_original_data,
        simulations: model.evaluation_simulations,
        dataset_sha256: fingerprint,
      },
      notes,
      finished_at: new Date().toISOString(),
    }).eq("id", runId);
    if (doneError) throw new Error(doneError.message);
    return { runId, forecasts: rows.length, series: data.series.length, modelVersion: model.model_version,
      historyEnd: data.history_end, notes };
  } catch (err) {
    if (runId) {
      await db.from("forecast_runs").update({ status: "failed", error_message: err.message, finished_at: new Date().toISOString() }).eq("id", runId);
    }
    throw err;
  } finally {
    running = false;
  }
}

module.exports = { runForecast, callAi, ForecastUnavailable, fingerprintOf };
