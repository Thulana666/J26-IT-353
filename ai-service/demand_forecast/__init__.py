"""Component 1: event-aware pharmaceutical demand forecasting.

Daily demand per pharmacy and medicine, forecast directly for horizons of
7, 14 and 30 days. Three model families:

* baselines: seasonal naive, 28-day moving average, additive Holt-Winters
  with a weekly season;
* model A: gradient boosting on demand history only (normal expected demand);
* model B: model A's features plus Component 1 event features
  (event-aware expected demand).

The service has no database access. The backend sends the data
(backend/src/forecasting/prepare.js) and stores the results.
"""
