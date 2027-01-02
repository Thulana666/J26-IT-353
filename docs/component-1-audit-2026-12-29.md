# Component 1 audit, 2026-12-29

Scope: news collection, NLP analysis, event processing, Recent News, Event
Overview, Impact Analysis, Demand, Event forecasts, roles and integration.
Nothing is committed. No model, dataset or experiment result was changed. No
migration was added.

## 1. Current implementation status

| Stage | Status | Checked how |
| --- | --- | --- |
| News collection (8 active sources) | Working | Live run: 8 of 8 sources ok, 29 new articles, 0 failed |
| Duplicate protection | Working | `event_articles.url` unique, upsert ignores duplicates. 15 repeated titles are separate WHO/ReliefWeb reports with different URLs |
| NLP analysis (hybrid model + rules) | Working | 29 of 29 analysed in the live run, 0 failed; 1,335 articles all `processed`, none stuck |
| Model unavailable | Handled | Run stops with `stopped` reason; articles stay pending (code: `pipeline.js`, `process-articles.js`) |
| Review flags | Working | 785 of 1,335 need review; reasons stored (rules_review, insufficient text, rules/model disagree, low confidence) |
| Event grouping | Working | 287+ events, 0 duplicate dedupe keys, 0 events without articles, 0 future dates |
| Relevance levels | Working | direct / indirect / uncertain / none stored; only direct and indirect create events |
| Concurrency | Working | One lock for Refresh, Analyse pending, Run AI services and the timer; forecast runs have their own lock (409 tested) |
| Recent News, Articles, Events | Real data | Admin-only processing actions checked in code |
| Event Overview | Real data | Footnote corrected (see 3) |
| Impact Analysis | Was mock, now real | Rebuilt on analysed events |
| Demand | Was mock, now real | Rebuilt on recorded sales |
| Event forecasts | Working, out of date | Run made and repeated live; dates now labelled |
| Backend API keys | Enforced | 6 Component 1 routes: 401 without key and with a wrong key |

## 2. Issues discovered

| # | Issue | Severity | State |
| --- | --- | --- | --- |
| 1 | Forecast for 10 Oct to 8 Nov 2026 shown with "next N days" wording and a KPI card that did not say it had passed | Critical | Fixed |
| 2 | Impact Analysis showed mock medicines with invented percentage changes | Critical | Fixed |
| 3 | Demand showed mock baselines and changes | Critical | Fixed |
| 4 | Every Generate forecast click added an identical run | High | Fixed |
| 4a | Pharmacy sales and forecasts labelled in warehouse packs ("carton") though they are counted in dispensing units (strip, sachet, inhaler) | High | Fixed |
| 5 | A run cut off by a backend restart stayed `running` for ever | Medium | Fixed |
| 6 | The final forecast-run update ignored database errors, so a run could report success while still marked running | Medium | Fixed |
| 7 | Event Overview footnote said there was no forecast and called Impact Analysis sample data | Medium | Fixed |
| 8 | After Run AI services only News, Articles and Events were refreshed, not Overview, Impact or Forecasts | Low | Fixed |
| 9 | `EVENT_INTEL_PIPELINE_INTERVAL_MINUTES` not documented in `backend/.env.example` | Low | Fixed |
| 10 | Admin view did not show how many pharmacies and warehouses could be forecast | Low | Added |
| 11 | 15 articles (non-English ReliefWeb, 2026-10-21) have no `analysis_version` | Low | Open, see 8 |
| 12 | 72 events titled "Flood – Sri Lanka" | Not a defect | Distinct dated floods since 1986 from ReliefWeb history; pages use the last 90 to 365 days |

## 3. Changes made

- `backend/src/forecasting/run.js`: dataset fingerprint (sales, events,
  pharmacies, medicines, model, horizon; not the export time) stored in
  `evaluation.dataset_sha256`; an unchanged input returns the existing run
  with `unchanged: true`; stale `running` runs (over 15 min) marked failed;
  final update error checked. `force` option kept for scripts.
- `frontend/src/components/dashboard/run-forecast-button.jsx`: says when no
  new run was needed and which sales date the run uses.
- `frontend/src/lib/data.js`: `getForecastWorkspace` returns `today`
  (Asia/Colombo) and, for admins, registry counts. Mock `getEvents`,
  `getMedicineImpacts`, `getDemand` replaced; `mock-data` no longer imported.
- `frontend/src/components/event-forecasts/forecast-details.jsx`: "Out of
  date" warning with days since the end and the reason; every total and the
  chart caption name their dates.
- `frontend/src/app/dashboard/medicine-impact/forecasts/page.js`: Forecast
  card reads "Out of date" with its dates; admin system section shows
  pharmacies with a district and warehouses.
- `frontend/src/components/event-intel/event-overview.jsx`: footnote corrected.
- `frontend/src/app/dashboard/medicine-impact/news/actions.js`: refresh
  revalidates all Component 1 pages.
- `frontend/src/lib/navigation.js`: descriptions of Impact Analysis, Demand
  and Forecasts match what they show (Component 1 entries only).
- `frontend/src/lib/forecasts.js`, `lib/data.js`, `forecast-details.jsx`,
  `forecast-chart.jsx`, Demand page: quantities labelled with
  `medicines.dispensing_unit` ("counted per strip of 10 tablets"), the unit
  pharmacy sales are recorded in.
- `backend/.env.example`, `docs/component-1-forecasting-data-readiness.md`:
  scheduler setting and forecast date limits.
- `backend/test/forecasting/run.test.js`: 2 fingerprint tests.

## 4. New functionality

- Impact Analysis: medicine categories that events of the last 90 days may
  raise, the events, the districts they are reported in, the reason, and
  whether the link is stored or from the reference list. Direction only, no
  quantities.
- Demand: units sold in the last 4 weeks against the 4 weeks before, per
  medicine, with out-of-stock days. Labelled as synthetic when it is. Admin
  sees all pharmacies, a pharmacy its own, a warehouse none.
- Duplicate-run protection and stale-run cleanup for forecasting.

## 5. Testing results

| Suite | Result |
| --- | --- |
| Backend `node --test` (all, Components 1 to 4) | 243 of 243 pass |
| Frontend `node --test src/lib/*.test.mjs` | 24 of 24 pass |
| AI service Component 1 (`test_demand_forecast`, `test_event_intel`, `test_event_service`, `test_rules_frozen`, `test_api`) | 64 run, OK, 1 skipped |
| ESLint `npx eslint src` | exit 0 |
| Live news pipeline run | completed: 29 collected, 29 analysed, 0 failed |
| Live forecast run | new run `51a23075` (420 values, 14 series); repeat returned `unchanged`; parallel call 409 |
| Backend auth | 401 on 6 routes without key and with a wrong key |
| Production build | Not run: 1.9 GB RAM free |
| Pages in a browser (admin, 1280 px and phone width) | Impact Analysis, Demand, Event forecasts and Event Overview render real data; Out of date, dates, units and registry counts shown; no new console errors |

## 6. Role verification

| Case | Behaviour |
| --- | --- |
| Main admin | All events, all forecasts, model status, run button, registry counts, all pharmacies on Demand |
| Pharmacist | Own pharmacy only. `getObserved` checks the pharmacy belongs to the user's organization; forecasts are read under RLS |
| Warehouse | National event view; no forecast quantities or sales (RLS gives warehouses none, and a district total of one pharmacy would reveal it). Checked in Warehouse mode: Event forecasts shows map, districts, medicines and events only; Demand shows the privacy message; Impact Analysis shows all 9 categories |
| Pharmacy without a district | Forecasts page asks for the district; Demand shows no sales history. No district is guessed |
| Warehouse without a district | National view, unaffected |
| User in several organizations | `my_access` returns the active organization; data follows it |
| Unexpected role | `viewFor` returns null; no data is shown |
| Processing actions | Server actions refuse anyone but an active main admin; backend refuses calls without the key |
| Cross-organization access | Blocked by RLS and by the organization check in `getObserved` |

Not tested with real accounts of each role: SAMPLE pharmacies have no users,
and the admin's test pharmacy has no district.

## 7. Data limitations

- All forecast history is synthetic (SAMPLE pharmacies, 2026-04-13 to
  2026-10-09). Real POS: 4 sale lines. Every run therefore covers
  2026-10-10 to 2026-11-08, which has passed. A current forecast needs real
  sales recorded up to today; dates were not shifted and no sales invented.
- Only 2 of 4 active pharmacies have a district (the SAMPLE ones); no
  warehouse has one.
- `event_medicine_impacts` is empty, so every medicine link comes from the
  hand-written reference list and is unreviewed.
- Experiments (section 6 of the readiness doc) show no reliable gain from
  event features; Holt-Winters is best on the original data.
- The NLP model was trained largely on AI-proposed labels that were accepted
  by a person; its scores are not independent real-world accuracy.
- 58 percent of articles are flagged for review.

## 8. Remaining work

| Item | Severity |
| --- | --- |
| Real pharmacy sales over at least 6 months, then re-run export and experiments | High (needed for a current, real forecast) |
| Districts for real pharmacies (pharmacy settings belong to Component 4) | High |
| Check the rebuilt pages in Pharmacy mode (admin and Warehouse mode checked; the test pharmacy has no district, so it shows the setup message) | Medium |
| Pharmacist review of the reference medicine list, stored as `event_medicine_impacts` | Medium |
| 15 non-English articles without `analysis_version`: confirm they were skipped by the language rule, not by a fault | Low |
| Production build when memory allows | Low |
| Review queue for the 785 flagged articles | Low |
| Page names differ between sidebar and heading ("Medicine impact" vs "Impact Analysis", "Event forecasts" vs "Forecasts"); sidebar labels are in shared navigation | Low |

## 8a. What this audit did not verify

- Pharmacy mode in the browser (no test pharmacy with a district).
- Recent News, Articles and Events pages were not re-tested in the browser in
  this audit; their filters, search and pagination were built and checked
  earlier. Their admin-only actions were checked in code.
- "Model unavailable" and "AI service down" were checked in code, not by
  stopping the service.
- NLP accuracy was not re-measured; existing experiment results stand.
- No production build (memory).

## 9. Component isolation

- Only Component 1 files changed. Shared files touched: `backend/.env.example`
  (comment lines in the Component 1 block) and `frontend/src/lib/navigation.js`
  (descriptions of three Component 1 entries).
- No change to authentication, roles, organizations, RLS policies,
  migrations, Components 2 to 4 code, trained models or datasets.
- Backend tests of all components pass (243 of 243).
