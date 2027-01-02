"""Training and evaluation of the demand forecasting experiments.

    python -m demand_forecast.experiment --dataset data/forecasting/datasets/<id>.json

For every scenario (original synthetic demand S0 and the controlled
simulations S1-S3), seed and horizon it compares, on the same chronological
test period:

    seasonal naive | 28-day moving average | Holt-Winters (weekly)
    A  gradient boosting, demand history only
    B1 A + event features (event subjects only, no reference-map prior)
    B2 A + event features + reference-map prior (mapped event counts)

Splits are by date (about 2/3 train, 1/6 validation, 1/6 test). Model
settings are chosen on validation only; the chosen model is refitted on
train + validation and scored once on test. Finally the models used by the
API are trained on the original (unsimulated) data and saved with their
metadata. Outputs go to data/forecasting/ (git-ignored).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import platform
from datetime import date, datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import sklearn

from .features import Rows, build_rows, feature_names, parse_dataset, subject_vocabulary
from .models import (GBM_GRID, HW_GRID, fit_gbm, holt_winters, mase_scale, metrics, moving_average,
                     predict_units, seasonal_naive)
from .simulate import RESPONSES, SCENARIOS, simulate, uplift_matrix

SERVICE_ROOT = Path(__file__).resolve().parent.parent
HORIZONS = (7, 14, 30)
MODEL_VARIANTS = {"A_history": "history", "B1_events_noprior": "events_noprior", "B2_events_full": "events_full"}
INTERVAL = (0.1, 0.9)


def subset(rows: Rows, mask: np.ndarray) -> Rows:
    idx = np.flatnonzero(mask)
    return Rows(X=rows.X[idx], ratio=rows.ratio[idx], level=rows.level[idx], actual=rows.actual[idx],
                stockout=rows.stockout[idx], series_index=rows.series_index[idx], day=rows.day[idx],
                origin=rows.origin[idx], active_events=[rows.active_events[i] for i in idx])


def split_days(series):
    start = min(s.start for s in series)
    end = max(s.end for s in series)
    n = end - start + 1
    return {"start": start, "train_end": start + int(n * 2 / 3) - 1, "val_end": start + int(n * 5 / 6) - 1, "end": end}


def iso(d: int) -> str:
    return date.fromordinal(int(d)).isoformat()


def block_bootstrap_diff(err_a: np.ndarray, err_b: np.ndarray, days: np.ndarray, seed: int, reps: int = 1000, block: int = 7):
    """95% interval of MAE(B) - MAE(A), resampling whole 7-day blocks of test days."""
    uniq = np.unique(days)
    if len(uniq) < 2:
        return None
    per_day = np.array([[np.abs(err_a[days == d]).sum(), np.abs(err_b[days == d]).sum(), (days == d).sum()] for d in uniq])
    blocks = [per_day[i:i + block] for i in range(0, len(uniq), block)]
    rng = np.random.default_rng(seed)
    diffs = []
    for _ in range(reps):
        pick = np.concatenate([blocks[i] for i in rng.integers(0, len(blocks), len(blocks))])
        diffs.append((pick[:, 1].sum() - pick[:, 0].sum()) / pick[:, 2].sum())
    lo, hi = np.percentile(diffs, [2.5, 97.5])
    return [float(lo), float(hi)]


def select_and_fit(rows_by_variant, split, seed):
    """Per variant: pick GBM settings on validation, refit on train+val. Returns fitted models and info."""
    out = {}
    for name, variant in MODEL_VARIANTS.items():
        rows = rows_by_variant[variant]
        tr = subset(rows, rows.day <= split["train_end"])
        va = subset(rows, (rows.day > split["train_end"]) & (rows.day <= split["val_end"]))
        best = None
        for params in GBM_GRID:
            m = fit_gbm(tr, params, seed)
            p = predict_units(m, va)
            ok = ~va.stockout
            mae = float(np.mean(np.abs(p[ok] - va.actual[ok])))
            if best is None or mae < best[0]:
                best = (mae, params, m, p)
        val_mae, params, val_model, val_pred = best
        ok = (~va.stockout) & (val_pred > 0)
        ratios = va.actual[ok] / val_pred[ok]
        q = [float(x) for x in np.quantile(ratios, INTERVAL)] if len(ratios) else [1.0, 1.0]
        final = fit_gbm(subset(rows, rows.day <= split["val_end"]), params, seed)
        out[name] = {"model": final, "params": params, "val_mae": val_mae, "interval_ratio": q}
    return out


def run_one(series, events, scenario, seed, horizon, split, vocab, codes):
    sim, ups, extra = simulate(series, events, scenario, seed)
    lag = SCENARIOS[scenario]["lag"]
    # where a response WOULD be (also for S0, as a negative control)
    window_ups = uplift_matrix(series, events, 1.0, lag, SCENARIOS[scenario].get("scope_weight"))
    scale = mase_scale(sim, split["train_end"])
    rows_by_variant = {v: build_rows(sim, events, horizon, v, vocab, codes) for v in set(MODEL_VARIANTS.values())}
    ref = rows_by_variant["history"]
    test_mask = ref.day > split["val_end"]
    te = subset(ref, test_mask)

    # Baselines (Holt-Winters weights chosen on validation)
    va = subset(ref, (ref.day > split["train_end"]) & (ref.day <= split["val_end"]))
    hw_best = min(HW_GRID, key=lambda ag: float(np.mean(np.abs(holt_winters(sim, va, *ag)[~va.stockout] - va.actual[~va.stockout]))))
    preds = {
        "seasonal_naive": seasonal_naive(sim, te),
        "moving_average_28": moving_average(sim, te),
        "holt_winters": holt_winters(sim, te, *hw_best),
    }
    fitted = select_and_fit(rows_by_variant, split, seed)
    for name, variant in MODEL_VARIANTS.items():
        preds[name] = predict_units(fitted[name]["model"], subset(rows_by_variant[variant], test_mask))

    ok = ~te.stockout
    in_window = np.array([window_ups[si][d - sim[si].start] > 0 for si, d in zip(te.series_index, te.day)])
    true_extra = np.array([extra[si][d - sim[si].start] for si, d in zip(te.series_index, te.day)])
    no_response = np.array([not any(sim[si].category in r for r in RESPONSES.values()) for si in te.series_index])

    result = {"scenario": scenario, "seed": seed, "horizon": horizon, "holt_winters_params": hw_best,
              "gbm": {k: {"params": v["params"], "val_mae": v["val_mae"], "interval_ratio": v["interval_ratio"]}
                      for k, v in fitted.items()},
              "test": {}, "event_window": {}, "control": {}, "recovery": {}, "bootstrap_B_minus_A": {}}
    for name, p in preds.items():
        result["test"][name] = metrics(te.actual, p, ok, scale)
        result["event_window"][name] = metrics(te.actual, p, ok & in_window, scale)
        result["control"][name] = metrics(te.actual, p, ok & no_response, scale)
    a = preds["A_history"]
    for b in ("B1_events_noprior", "B2_events_full"):
        w = ok & in_window
        injected = true_extra[w].sum()
        result["recovery"][b] = {
            # share of the injected extra units that model B adds on top of model A
            "share_of_injected_uplift": float((preds[b][w] - a[w]).sum() / injected) if injected > 0 else None,
            "mean_added_units_event_window": float((preds[b][w] - a[w]).mean()) if w.any() else None,
            "mean_added_units_control": float((preds[b][ok & no_response] - a[ok & no_response]).mean()) if (ok & no_response).any() else None,
        }
        result["bootstrap_B_minus_A"][b] = {
            "all": block_bootstrap_diff(te.actual[ok] - a[ok], te.actual[ok] - preds[b][ok], te.day[ok], seed),
            "event_window": block_bootstrap_diff(te.actual[w] - a[w], te.actual[w] - preds[b][w], te.day[w], seed),
        }
    q = fitted["B2_events_full"]["interval_ratio"]
    pb = preds["B2_events_full"]
    inside = (te.actual >= pb * q[0]) & (te.actual <= pb * q[1])
    result["interval_coverage_B2"] = float(inside[ok].mean()) if ok.any() else None
    result["injected_extra_units_test"] = float(true_extra[ok].sum())
    return result


def summarise(results):
    table = {}
    for r in results:
        key = (r["scenario"], r["horizon"])
        t = table.setdefault(key, {})
        for section in ("test", "event_window", "control"):
            for model, m in r[section].items():
                t.setdefault(section, {}).setdefault(model, []).append(m.get("mae"))
        for b, rec in r["recovery"].items():
            t.setdefault("recovery", {}).setdefault(b, []).append(rec["share_of_injected_uplift"])
        for b, bs in r["bootstrap_B_minus_A"].items():
            t.setdefault("bootstrap_event_window", {}).setdefault(b, []).append(bs["event_window"])
        t.setdefault("interval_coverage_B2", []).append(r["interval_coverage_B2"])
    out = []
    for (scenario, horizon), t in sorted(table.items()):
        def agg(vals):
            v = np.array([x for x in vals if x is not None], dtype=float)
            return {"mean": float(v.mean()), "sd": float(v.std(ddof=1)) if len(v) > 1 else 0.0} if len(v) else None
        row = {"scenario": scenario, "horizon": horizon}
        for section in ("test", "event_window", "control"):
            row[section] = {m: agg(v) for m, v in t[section].items()}
        row["recovery"] = {b: agg(v) for b, v in t["recovery"].items()}
        row["bootstrap_event_window"] = t["bootstrap_event_window"]
        row["interval_coverage_B2"] = agg(t["interval_coverage_B2"])
        out.append(row)
    return out


def train_deployable(series, events, split, vocab, codes, seed, out_dir: Path, meta_common: dict, s0_summary):
    """Models for the API: trained on the original data (no simulation)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    horizons = {}
    for h in HORIZONS:
        rows = {v: build_rows(series, events, h, v, vocab, codes) for v in ("history", "events_full")}
        fitted = select_and_fit({**rows, "events_noprior": rows["history"]}, split, seed)
        entry = {}
        for name, variant in (("A_history", "history"), ("B2_events_full", "events_full")):
            info = fitted[name]
            # Deployed model: same settings, refitted on all history up to the last day.
            model = fit_gbm(rows[variant], info["params"], seed)
            file = f"h{h}_{name}.joblib"
            joblib.dump(model, out_dir / file)
            entry[name] = {"file": file, "variant": variant, "params": info["params"],
                           "features": feature_names(variant, vocab), "interval_ratio": info["interval_ratio"]}
        horizons[str(h)] = entry
    meta = {**meta_common, "horizons": horizons, "subject_vocabulary": vocab, "medicine_codes": codes,
            "evaluation_original_data": s0_summary["original"], "evaluation_simulations": s0_summary["simulations"]}
    (out_dir / "metadata.json").write_text(json.dumps(meta, indent=2))
    return meta


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", required=True)
    ap.add_argument("--seeds", type=int, nargs="+", default=[13, 42, 7])
    ap.add_argument("--scenarios", nargs="+", default=list(SCENARIOS))
    ap.add_argument("--horizons", type=int, nargs="+", default=list(HORIZONS))
    ap.add_argument("--out", default=str(SERVICE_ROOT / "data" / "forecasting"))
    args = ap.parse_args(argv)

    raw = Path(args.dataset).read_bytes()
    data = json.loads(raw)
    series, events = parse_dataset(data)
    split = split_days(series)
    vocab = subject_vocabulary(events, before=split["train_end"] + 1)
    codes = {mid: i for i, mid in enumerate(sorted({s.medicine_id for s in series}))}
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    common = {
        "dataset_id": data.get("dataset_id"), "dataset_sha256": hashlib.sha256(raw).hexdigest(),
        "data_provenance": sorted({s.provenance for s in series}),
        "split": {k: iso(v) for k, v in split.items()},
        "series": len(series), "events": len(events), "subject_vocabulary": vocab,
        "python": platform.python_version(), "sklearn": sklearn.__version__, "created_at": stamp,
    }

    results = []
    for scenario in args.scenarios:
        for seed in args.seeds:
            for h in args.horizons:
                r = run_one(series, events, scenario, seed, h, split, vocab, codes)
                results.append(r)
                print(f"{scenario} seed={seed} h={h}: test MAE A={r['test']['A_history']['mae']:.2f} "
                      f"B2={r['test']['B2_events_full']['mae']:.2f} HW={r['test']['holt_winters']['mae']:.2f}", flush=True)
    summary = summarise(results)

    exp_dir = Path(args.out) / "experiments" / f"exp_{stamp}"
    exp_dir.mkdir(parents=True, exist_ok=True)
    (exp_dir / "results.json").write_text(json.dumps({**common, "scenarios": SCENARIOS, "responses": RESPONSES,
                                                      "runs": results, "summary": summary}, indent=2))

    s0 = {"original": [r for r in summary if r["scenario"] == "S0_none"],
          "simulations": [r for r in summary if r["scenario"] != "S0_none"]}
    model_dir = Path(args.out) / "models" / f"forecast_{stamp}"
    train_deployable(series, events, split, vocab, codes, args.seeds[0], model_dir,
                     {**common, "model_version": f"forecast_{stamp}", "seed": args.seeds[0],
                      "experiment": exp_dir.name}, s0)
    print(f"results: {exp_dir}\nmodels:  {model_dir}")


if __name__ == "__main__":
    main()
