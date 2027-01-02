# Component 1 - Forecasting data-readiness audit

Audit date: 2026-12-29. Read-only queries against the project's Supabase
database (service role) and a review of the schema and seed scripts. No data
was changed.

## 1. What exists today

| Area | Status |
|---|---|
| `demand_records` (Component 1 demand table) | **0 rows** |
| `medicine_categories` | **0 rows**; none of the 10 `medicines` has a category |
| `event_medicine_impacts` | **0 rows**; event-to-medicine links exist only as a rule map in `frontend/src/lib/event-medicine-map.js`, computed on page load |
| `forecast_runs`, `demand_forecasts`, `event_features_daily` | Not created (named in the plan only) |
| Forecasts and Demand pages (`/dashboard/medicine-impact/forecasts`, `/demand`) | **Mock data** (`frontend/src/lib/mock-data.js` via `getForecasts` / `getDemand`) |
| Component 4 pharmacy forecasting | Separate: linear regression vs moving average in `pharmacy_forecast_runs` / `pharmacy_demand_forecasts` (16 runs, 3,300 rows). Not Component 1 and not changed by this work |

## 2. Demand and sales data

| Source | Provenance | Volume | Dates |
|---|---|---|---|
| `sales.source = 'synthetic_seed'` | **Synthetic/demo** (`supabase/seed/sample_pharmacy.sql`) | 360 sales, 2,371 lines, 22,312 units | 2026-04-13 .. 2026-10-09, all 180 days |
| `sales.source = 'pos'` | **Real operational** (test POS use) | 4 sales, 4 lines, 112 units | 4 days, 2026-10-14 .. 2026-10-21 |
| `stock_movements` | 2,544 of 2,559 are synthetic (notes `SAMPLE synthetic`) | 62 rows reach on-hand 0 | 2026-04-13 .. 2026-10-22 |

- Series: 14 pharmacy x medicine series, all synthetic (2 SAMPLE pharmacies x
  7 medicines). 13 have 120 or more sale-days. The real POS data has 2 series
  with 1 to 3 points each: unusable for training or evaluation.
- Timestamps: yes (`sale_items.sold_at`), so demand can be grouped by day,
  week, medicine and pharmacy.
- Location: **all 4 pharmacies have `location_id = NULL`**, so demand cannot be
  joined to districts and therefore not to event districts.
- Stockouts: derivable from `stock_movements.on_hand_after = 0`. A zero-sale
  day can then be told apart from a stocked-out day for the synthetic series.
- Duplicates and missing dates: the synthetic generator writes one sale per
  pharmacy per day, so there are no gaps or duplicates. Not meaningful for real
  data yet.
- How the synthetic demand is generated: base level x weekday pattern x annual
  sine seasonality x linear trend x noise, plus one injected supply stockout
  and one demand spike. **It contains no event effect.** Any relation between
  these series and real events would be coincidence.

## 3. External event intelligence (real, from Component 1)

- 287 NLP-generated events (natural_disaster 232, disease_outbreak 46, other 9),
  938 event-location links, 1,306 analysed articles. Event dates span 1984 to
  2026; 189 events are from 2023 onwards.
- 25 events start inside the synthetic sales window, 8 of them with a Sri
  Lankan district or province (for example Colombo, Kandy, Galle).
- Severity is not rated by the NLP pipeline (fixed default), so it cannot be a
  reliable feature.

## 4. Classification

| Class | Data |
|---|---|
| Real operational | 4 POS sales lines; pharmacy and medicine master data |
| Synthetic/demo | 180-day sales and stock history of the 2 SAMPLE pharmacies |
| External event intelligence | events, event_locations, event_articles (NLP) |
| Derived/estimated | rule-based event-to-medicine map (not stored) |

## 5. Conclusion

1. There is **no real historical medicine demand** that supports training or
   evaluating any forecasting model.
2. The synthetic history can support a working pipeline and a
   historical-demand baseline. Its accuracy figures describe the generator,
   not real pharmacies, and must be labelled as synthetic.
3. An event-aware model **cannot be validly evaluated** on this data. The
   generator has no event effect, so the honest expected result is "no
   improvement". Adding an event effect to the generator and then
   "discovering" it would be circular.
4. Prerequisites for any event-demand link: pharmacies need a district
   (`location_id`), and medicines need a category that matches the event map.

## 6. Experiment results (2026-12-29)

Run: `python -m demand_forecast.experiment --dataset data/forecasting/datasets/forecast_synthetic_seed_20261229T143258Z.json`
(5 scenarios x 3 seeds x 3 horizons, about 5 s per run). Output:
`ai-service/data/forecasting/experiments/exp_*/results.json` and the deployed
models in `ai-service/data/forecasting/models/forecast_20261229T143819Z/`
(both git-ignored).

Data: 14 series (2 SAMPLE pharmacies x 7 medicines), 180 days. Train to
2026-08-10, validation to 2026-09-09, test 2026-09-10 to 2026-10-09. Settings
chosen on validation, test used once. Stock-out days excluded from targets and
metrics. 195 NLP events cover the pharmacies (238 national, 107 district, 3
province links).

Models: seasonal naive (SN), 28-day moving average (MA), Holt-Winters weekly
(HW), gradient boosting with history only (A), plus event features (B1), plus
event features and the reference event-medicine map (B2, the "event-aware"
model).

### Test MAE (units per day, mean over 3 seeds)

| Scenario | h | SN | MA | HW | A | B1 | B2 |
|---|---|---|---|---|---|---|---|
| S0 original synthetic | 7 | 2.98 | 2.66 | **2.24** | 2.34 | 2.32 | 2.34 |
| S0 original synthetic | 14 | 2.68 | 2.66 | **2.29** | 2.34 | 2.35 | 2.35 |
| S0 original synthetic | 30 | 3.08 | 2.67 | **2.31** | 2.43 | 2.42 | 2.44 |
| S1 strong | 7 | 4.04 | 3.47 | 3.17 | 3.26 | **3.12** | **3.12** |
| S1 strong | 14 | 3.99 | 3.46 | 3.24 | **3.12** | 3.20 | 3.30 |
| S1 strong | 30 | 3.98 | 3.64 | **3.21** | 3.38 | 3.40 | 3.29 |
| S2 moderate, 7-day lag | 7 | 3.29 | 2.96 | **2.47** | 2.51 | 2.59 | 2.64 |
| S2 moderate, 7-day lag | 14 | 3.02 | 2.98 | **2.54** | 2.60 | 2.57 | 2.57 |
| S2 moderate, 7-day lag | 30 | 3.57 | 2.98 | **2.59** | 2.76 | 2.70 | 2.71 |
| S3 weak | 7 | 3.14 | 2.80 | **2.37** | 2.44 | 2.41 | 2.42 |
| S3 weak | 14 | 2.90 | 2.80 | **2.42** | 2.45 | 2.45 | 2.44 |
| S3 weak | 30 | 3.23 | 2.82 | **2.47** | 2.56 | 2.54 | 2.56 |
| S4 strong, local only | 7 | 3.91 | 3.36 | 3.06 | 3.04 | **2.92** | 2.97 |
| S4 strong, local only | 14 | 4.03 | 3.32 | 3.13 | **2.83** | 2.89 | 2.96 |
| S4 strong, local only | 30 | 3.71 | 3.50 | 3.00 | 3.03 | 3.09 | 3.09 |

Seed standard deviations are 0.01 to 0.26 (see `results.json`).

### Event periods, controls and recovery (B2 vs A)

| Scenario | h | Event-window MAE A | B2 | Share of injected uplift recovered by B2 |
|---|---|---|---|---|
| S1 | 7 | 4.10 | 3.89 | 21% |
| S1 | 14 | 3.87 | 4.17 | 22% |
| S1 | 30 | 4.34 | 4.19 | -2% |
| S2 | 7 | 3.07 | 3.25 | 20% |
| S2 | 14/30 | 3.19 / 3.48 | 3.14 / 3.41 | -7% / -5% |
| S3 | 7 | 2.84 | 2.82 | 30% |
| S4 | 7 | 4.76 | 4.76 | 17% |
| S4 | 14 | 4.19 | 4.58 | 10% |
| S4 | 30 | 4.76 | 5.10 | -1% |

- Block-bootstrap 95% intervals of MAE(B2) - MAE(A) in event periods include
  zero for S0, S1 h7, S2 h30 and S3 at most seeds. B2 is reliably worse for
  S4 at h14 and h30 on 2 of 3 seeds. No scenario shows a reliable B2 gain.
- Control medicines (no simulated response): MAE 1.7 to 1.9 for both A and
  B2, so the event features do not add spurious demand where none was
  injected.
- Empirical 10-90% range coverage on test: 0.79 to 0.84 (nominal 0.80).

### Interpretation

1. Original synthetic data (S0, the negative control): Holt-Winters is best.
   Event features neither help nor hurt, which is the correct result because
   the generator has no event effect.
2. Controlled simulation: the event-aware model recovers only 10-30% of a
   known injected uplift at 7 days ahead and almost none at 14-30 days. Its
   overall error is within noise of the history-only model.
3. Main reason (observed in the data): Sri Lankan flood and dengue reports are
   nearly continuous in the national news. The 28-day level absorbs most of a
   long-running effect, and "event active" is true on most days, so the
   features carry little contrast. Only 14 series and about 120 training days
   limit the model further.
4. These results demonstrate the implementation and the evaluation method.
   They do not demonstrate that real Sri Lankan pharmaceutical demand responds
   to events, and they are not real-world forecasting accuracy.

### Ready for real pharmacy data

- `loadDataset` already reads real POS sales (`sales.source = 'pos'`) and
  prefers them over synthetic history once any pharmacy has 56 days of real
  sales in a known district. Real and synthetic sales are never mixed in one
  run.
- Needed first: at least about 6 months of real daily sales per pharmacy
  (more for annual seasonality), pharmacy districts set, medicine categories
  set, and stock movements recorded so stock-out days can be excluded.
- Then re-run the export and the experiment; the same splits, baselines,
  metrics and bootstrap comparison apply without code changes.
- Worth testing on real data: a shorter event window, event-novelty features
  (first report in a district), and dropping national reports.

### Forecast dates (checked 2026-12-29)

- The synthetic history ends on 2026-10-09, so every run forecasts
  2026-10-10 to 2026-11-08. That period has passed. A new run cannot move it:
  a forecast starts the day after the newest recorded sale, and no sales
  after 2026-10-09 exist. Shifting the demo dates or inventing recent sales
  would misrepresent the data, so neither is done.
- The Event forecasts page shows such a run as "Out of date", with the
  dates it covers and the reason. Totals are labelled with their dates, not
  "next N days".
- A run stores a fingerprint (`forecast_runs.evaluation.dataset_sha256`) of
  the sales, events and model it used. Generate forecast makes no new run when
  nothing changed since the last successful one; new articles or new sales do
  make one. Runs still marked running after 15 minutes (backend stopped
  mid-run) are marked failed at the next run.
- Experiment results in section 6 are unchanged.
