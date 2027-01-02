"""Baselines, the gradient-boosting models (A: history only, B: event-aware) and metrics."""

from __future__ import annotations

from datetime import date

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor

from .features import HISTORY_DAYS, Rows, Series

# ---------------------------------------------------------------------------
# Baselines (history only, no fitting except the Holt-Winters smoothing weights)
# ---------------------------------------------------------------------------


def _masked(s: Series) -> np.ndarray:
    return np.where(s.stockout, np.nan, s.qty)


def seasonal_naive(series: list[Series], rows: Rows) -> np.ndarray:
    """Latest same-weekday demand known at the origin."""
    out = np.empty(len(rows.day))
    for k, (si, t, o) in enumerate(zip(rows.series_index, rows.day, rows.origin)):
        s = series[si]
        lead = t - o
        j = (t - s.start) - 7 * int(np.ceil(lead / 7))
        v = _masked(s)[j] if j >= 0 else np.nan
        out[k] = rows.level[k] if np.isnan(v) else v
    return out


def moving_average(series: list[Series], rows: Rows) -> np.ndarray:
    """Mean of the 28 days up to the origin (stock-out days left out)."""
    out = np.empty(len(rows.day))
    for k, (si, o) in enumerate(zip(rows.series_index, rows.origin)):
        m = _masked(series[si])
        j = o - series[si].start
        window = m[j - HISTORY_DAYS + 1:j + 1]
        out[k] = np.nanmean(window) if np.any(~np.isnan(window)) else 0.0
    return out


def holt_winters_states(qty: np.ndarray, alpha: float, gamma: float, season: int = 7):
    """Additive level + weekly season, no trend. Missing days keep the previous state.

    Returns level[d] and season matrix seas[d, k] after observing day d.
    """
    n = len(qty)
    init = qty[:HISTORY_DAYS]
    level0 = np.nanmean(init) if np.any(~np.isnan(init)) else 0.0
    seas = np.zeros(season)
    for k in range(season):
        vals = init[k::season]
        vals = vals[~np.isnan(vals)]
        seas[k] = (vals.mean() - level0) if len(vals) else 0.0
    levels = np.empty(n)
    seasons = np.empty((n, season))
    level = level0
    for d in range(n):
        k = d % season
        y = qty[d]
        if not np.isnan(y):
            new_level = alpha * (y - seas[k]) + (1 - alpha) * level
            seas[k] = gamma * (y - new_level) + (1 - gamma) * seas[k]
            level = new_level
        levels[d] = level
        seasons[d] = seas
    return levels, seasons


def holt_winters(series: list[Series], rows: Rows, alpha: float, gamma: float) -> np.ndarray:
    cache = {}
    out = np.empty(len(rows.day))
    for k, (si, t, o) in enumerate(zip(rows.series_index, rows.day, rows.origin)):
        if si not in cache:
            cache[si] = holt_winters_states(_masked(series[si]), alpha, gamma)
        levels, seasons = cache[si]
        s = series[si]
        j = o - s.start
        out[k] = levels[j] + seasons[j][(t - s.start) % 7]
    return np.clip(out, 0, None)


HW_GRID = [(a, g) for a in (0.05, 0.1, 0.2, 0.3) for g in (0.05, 0.1, 0.2)]

# ---------------------------------------------------------------------------
# Gradient boosting on the demand ratio
# ---------------------------------------------------------------------------

GBM_GRID = [
    {"learning_rate": lr, "max_leaf_nodes": leaves, "max_iter": 300, "min_samples_leaf": 20, "l2_regularization": 1.0}
    for lr in (0.03, 0.08) for leaves in (7, 15)
]
CATEGORICAL = [0, 1]   # dow, medicine (see features.DEMAND_FEATURES)


def fit_gbm(rows: Rows, params: dict, seed: int) -> HistGradientBoostingRegressor:
    train = ~np.isnan(rows.ratio)
    model = HistGradientBoostingRegressor(
        loss="squared_error", categorical_features=CATEGORICAL, random_state=seed,
        early_stopping=False, **params,
    )
    model.fit(rows.X[train], rows.ratio[train])
    return model


def predict_units(model, rows: Rows) -> np.ndarray:
    if len(rows.day) == 0:
        return np.empty(0)
    return np.clip(model.predict(rows.X), 0, None) * rows.level

# ---------------------------------------------------------------------------
# Metrics (stock-out target days are excluded: their zero is not demand)
# ---------------------------------------------------------------------------


def mase_scale(series: list[Series], last_day: int) -> float:
    """Mean absolute weekly-naive change on the training days, pooled over series."""
    diffs = []
    for s in series:
        m = _masked(s)
        stop = min(len(m), last_day - s.start + 1)
        d = np.abs(m[7:stop] - m[:stop - 7])
        diffs.append(d[~np.isnan(d)])
    allv = np.concatenate(diffs) if diffs else np.array([])
    return float(allv.mean()) if len(allv) else float("nan")


def metrics(actual: np.ndarray, pred: np.ndarray, mask: np.ndarray, scale: float) -> dict:
    a, p = actual[mask], pred[mask]
    if len(a) == 0:
        return {"n": 0}
    err = p - a
    mae = float(np.mean(np.abs(err)))
    return {
        "n": int(len(a)),
        "mae": mae,
        "rmse": float(np.sqrt(np.mean(err ** 2))),
        # WAPE instead of MAPE: daily demand has zero days, where MAPE is undefined.
        "wape": float(np.sum(np.abs(err)) / np.sum(a)) if np.sum(a) > 0 else None,
        "mase": mae / scale if scale and not np.isnan(scale) else None,
        "bias": float(np.mean(err)),
    }


def weekday(ordinal_day: int) -> int:
    return date.fromordinal(int(ordinal_day)).weekday()
