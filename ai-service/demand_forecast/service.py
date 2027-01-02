"""Inference with the saved forecasting models.

DEMAND_FORECAST_MODEL_DIR (environment or ai-service/.env, relative to
ai-service/) points at a folder written by demand_forecast.experiment:
metadata.json plus one joblib file per horizon and model. Without it the
endpoints answer 501.

For day k after the last day of history the direct model for the smallest
trained horizon >= k is used (7, 14 or 30 days).
"""

from __future__ import annotations

import json
import os
from datetime import date
from pathlib import Path

import joblib
import numpy as np

from event_intel.service.inference import SERVICE_ROOT, load_env_file

from .features import build_rows, parse_dataset

_cache: dict = {}


class NotConfigured(RuntimeError):
    pass


def _model_dir() -> Path:
    load_env_file()
    raw = os.environ.get("DEMAND_FORECAST_MODEL_DIR", "").strip()
    if not raw:
        raise NotConfigured("DEMAND_FORECAST_MODEL_DIR is not set")
    path = Path(raw)
    path = path if path.is_absolute() else SERVICE_ROOT / path
    if not (path / "metadata.json").is_file():
        raise NotConfigured(f"No metadata.json in {path}")
    return path


def load() -> dict:
    directory = _model_dir()
    if _cache.get("dir") != directory:
        meta = json.loads((directory / "metadata.json").read_text())
        models = {h: {name: joblib.load(directory / m["file"]) for name, m in entry.items()}
                  for h, entry in meta["horizons"].items()}
        _cache.clear()
        _cache.update({"dir": directory, "meta": meta, "models": models})
    return _cache


def reset() -> None:
    _cache.clear()


def status() -> dict:
    meta = load()["meta"]
    return {
        "status": "ok",
        "model_version": meta["model_version"],
        "trained_on": {"dataset_id": meta["dataset_id"], "dataset_sha256": meta["dataset_sha256"],
                       "data_provenance": meta["data_provenance"], "split": meta["split"]},
        "horizons": sorted(int(h) for h in meta["horizons"]),
        "subject_vocabulary": meta["subject_vocabulary"],
        "evaluation_original_data": meta.get("evaluation_original_data"),
        "evaluation_simulations": meta.get("evaluation_simulations"),
    }


def _horizon_for(k: int, horizons: list[int]) -> int:
    for h in horizons:
        if k <= h:
            return h
    raise ValueError(f"horizon day {k} is beyond the longest trained horizon ({horizons[-1]})")


def predict(data: dict, horizon_days: int) -> dict:
    state = load()
    meta, models = state["meta"], state["models"]
    horizons = sorted(int(h) for h in meta["horizons"])
    if not 1 <= horizon_days <= horizons[-1]:
        raise ValueError(f"horizon_days must be between 1 and {horizons[-1]}")
    series, events = parse_dataset(data)
    if not series:
        raise ValueError("no series to forecast")
    codes = meta["medicine_codes"]
    vocab = meta["subject_vocabulary"]
    event_by_id = {e.id: e for e in events}

    out = []
    previous = 0
    for h in horizons:
        lo, hi = previous + 1, min(h, horizon_days)
        previous = h
        if lo > hi:
            continue
        entry = meta["horizons"][str(h)]
        a_rows = build_rows(series, events, h, entry["A_history"]["variant"], vocab, codes, targets_beyond_history=hi)
        b_rows = build_rows(series, events, h, entry["B2_events_full"]["variant"], vocab, codes, targets_beyond_history=hi)
        future = np.isnan(a_rows.actual) & (a_rows.day - a_rows.origin >= lo) & (a_rows.day - a_rows.origin <= hi)
        idx = np.flatnonzero(future)
        normal = np.clip(models[str(h)]["A_history"].predict(a_rows.X[idx]), 0, None) * a_rows.level[idx]
        aware = np.clip(models[str(h)]["B2_events_full"].predict(b_rows.X[idx]), 0, None) * b_rows.level[idx]
        q_lo, q_hi = entry["B2_events_full"]["interval_ratio"]
        for j, i in enumerate(idx):
            s = series[a_rows.series_index[i]]
            related = []
            for eid in b_rows.active_events[i]:
                e = event_by_id[eid]
                related.append({"event_id": eid, "subject": e.subject, "scope": e.coverage.get(s.pharmacy_id),
                                "mapped_increase": bool(s.category and s.category in e.increase_categories),
                                "days_since_start": int(a_rows.day[i] - e.started)})
            out.append({
                "pharmacy_id": s.pharmacy_id, "medicine_id": s.medicine_id,
                "forecast_date": date.fromordinal(int(a_rows.day[i])).isoformat(),
                "horizon_day": int(a_rows.day[i] - a_rows.origin[i]), "model_horizon": h,
                "normal_qty": round(float(normal[j]), 2), "event_aware_qty": round(float(aware[j]), 2),
                "lower_qty": round(float(aware[j] * q_lo), 2), "upper_qty": round(float(aware[j] * q_hi), 2),
                "related_events": related,
            })
    out.sort(key=lambda r: (r["pharmacy_id"], r["medicine_id"], r["forecast_date"]))
    return {"model_version": meta["model_version"], "trained_on_provenance": meta["data_provenance"],
            "history_end": max(date.fromordinal(s.end).isoformat() for s in series), "forecasts": out}
