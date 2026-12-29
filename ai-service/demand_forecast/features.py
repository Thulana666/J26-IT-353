"""Feature rows for direct h-day-ahead daily demand forecasting.

For a target day t and horizon h the forecast origin is o = t - h. Every
feature uses only information available at o:

* demand features use sales on days <= o (stock-out days are treated as
  missing, because a zero there means "could not sell");
* an event is used only if it was known by o (first article published on or
  before o) and covers the pharmacy (district, province or national report).

The model predicts the ratio of demand to the recent level (28-day mean), so
one model can be shared by medicines with very different volumes and event
effects act multiplicatively.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

import numpy as np

HISTORY_DAYS = 28          # days of history needed before the first origin
EVENT_WINDOW_DAYS = 42     # an event counts as active for this many days after it starts
NO_EVENT = -1           # "days since start" when no such event is active
SCOPE_RANK = {"district": 3, "province": 2, "national": 1}

DEMAND_FEATURES = ["dow", "medicine", "same_dow_ratio", "mean7_ratio", "dow4_ratio", "stockout_share28", "horizon"]
MAPPED_FEATURES = ["ev_mapped_count", "ev_mapped_days", "ev_mapped_local", "ev_mapped_reports"]

VARIANTS = ("history", "events_noprior", "events_full")


def ordinal(day: str) -> int:
    return date.fromisoformat(day[:10]).toordinal()


@dataclass
class Series:
    pharmacy_id: str
    medicine_id: str
    category: str | None
    start: int                      # ordinal of day 0
    qty: np.ndarray                 # float, daily units
    stockout: np.ndarray            # bool
    provenance: str = "unknown"

    @property
    def end(self) -> int:
        return self.start + len(self.qty) - 1


@dataclass
class Event:
    id: str
    subject: str
    started: int
    known: int
    reports: int
    increase_categories: frozenset
    coverage: dict = field(default_factory=dict)   # pharmacy_id -> scope


def parse_dataset(data: dict) -> tuple[list[Series], list[Event]]:
    """Dataset JSON (backend/src/forecasting/prepare.js) -> series and events."""
    categories = {m["id"]: m.get("category") for m in data.get("medicines", [])}
    series = [
        Series(
            pharmacy_id=s["pharmacy_id"], medicine_id=s["medicine_id"], category=categories.get(s["medicine_id"]),
            start=ordinal(s["start"]), qty=np.asarray(s["qty"], dtype=float),
            stockout=np.asarray(s["stockout"], dtype=bool), provenance=s.get("provenance", "unknown"),
        )
        for s in data["series"]
    ]
    events = [
        Event(
            id=e["id"], subject=e["subject"], started=ordinal(e["started_at"]),
            # never treat an event as known before it started (conservative against leakage)
            known=max(ordinal(e["known_at"]), ordinal(e["started_at"])),
            reports=int(e.get("reports", 0)), increase_categories=frozenset(e.get("increase_categories", [])),
            coverage=dict(e.get("coverage", {})),
        )
        for e in data["events"]
    ]
    return series, events


def subject_vocabulary(events: list[Event], before: int, min_events: int = 2) -> list[str]:
    """Event subjects with enough covering events started before `before` (training data only)."""
    counts: dict[str, int] = {}
    for e in events:
        if e.started < before and e.coverage:
            counts[e.subject] = counts.get(e.subject, 0) + 1
    return sorted(s for s, n in counts.items() if n >= min_events)


def feature_names(variant: str, vocab: list[str]) -> list[str]:
    names = list(DEMAND_FEATURES)
    if variant in ("events_noprior", "events_full"):
        names += ["ev_active_count"]
        for s in vocab:
            names += [f"ev[{s}]_days", f"ev[{s}]_scope"]
    if variant == "events_full":
        names += MAPPED_FEATURES
    return names


def _nanmean(values: np.ndarray) -> float:
    return float(np.mean(values[~np.isnan(values)])) if np.any(~np.isnan(values)) else float("nan")


@dataclass
class Rows:
    X: np.ndarray
    ratio: np.ndarray        # target: demand / level (NaN on stock-out targets)
    level: np.ndarray        # recent level used to scale predictions back to units
    actual: np.ndarray       # observed units on the target day
    stockout: np.ndarray     # target day was a stock-out (excluded from training and metrics)
    series_index: np.ndarray
    day: np.ndarray          # ordinal of the target day
    origin: np.ndarray       # ordinal of the forecast origin
    active_events: list      # per row: event ids considered active


def level_of(qty_masked: np.ndarray, o: int) -> float:
    lv = _nanmean(qty_masked[o - HISTORY_DAYS + 1:o + 1])
    return max(lv if not np.isnan(lv) else 0.0, 0.5)


def build_rows(series: list[Series], events: list[Event], horizon: int, variant: str, vocab: list[str],
               medicine_codes: dict[str, int], first_day: int | None = None, last_day: int | None = None,
               targets_beyond_history: int = 0) -> Rows:
    """Feature rows for every target day in [first_day, last_day].

    With targets_beyond_history > 0 rows are also built for days after the end
    of each series (true forecasts: actual is NaN), using the last day of
    history as the origin for every such day.
    """
    names = feature_names(variant, vocab)
    use_events = variant != "history"
    by_pharmacy: dict[str, list[Event]] = {}
    for e in events:
        for pid in e.coverage:
            by_pharmacy.setdefault(pid, []).append(e)

    out = {k: [] for k in ("X", "ratio", "level", "actual", "stockout", "series_index", "day", "origin", "active")}
    for si, s in enumerate(series):
        masked = np.where(s.stockout, np.nan, s.qty)
        n = len(s.qty)
        candidates = [(i, i - horizon) for i in range(n)]
        candidates += [(n - 1 + k, n - 1) for k in range(1, targets_beyond_history + 1)]
        for i, o in candidates:
            if o < HISTORY_DAYS - 1:
                continue
            t = s.start + i
            if first_day is not None and t < first_day:
                continue
            if last_day is not None and t > last_day:
                continue
            lead = i - o
            level = level_of(masked, o)
            # latest same-weekday value known at the origin
            back = 7 * int(np.ceil(lead / 7))
            same = masked[i - back] if 0 <= i - back <= o else np.nan
            last4 = [masked[i - 7 * k] for k in range(int(np.ceil(lead / 7)), int(np.ceil(lead / 7)) + 4) if 0 <= i - 7 * k <= o]
            dow4 = _nanmean(np.asarray(last4, dtype=float)) if last4 else np.nan
            mean7 = _nanmean(masked[o - 6:o + 1])
            row = [
                date.fromordinal(t).weekday(),
                medicine_codes.get(s.medicine_id, np.nan),
                same / level, mean7 / level, dow4 / level,
                float(np.mean(s.stockout[o - HISTORY_DAYS + 1:o + 1])),
                lead,
            ]
            active_ids = []
            if use_events:
                active = [e for e in by_pharmacy.get(s.pharmacy_id, [])
                          if e.known <= s.start + o and 0 <= t - e.started <= EVENT_WINDOW_DAYS]
                active_ids = [e.id for e in active]
                row.append(len(active))
                for subj in vocab:
                    hits = [e for e in active if e.subject == subj]
                    row.append(min(t - e.started for e in hits) if hits else NO_EVENT)
                    row.append(max(SCOPE_RANK[e.coverage[s.pharmacy_id]] for e in hits) if hits else 0)
                if variant == "events_full":
                    mapped = [e for e in active if s.category and s.category in e.increase_categories]
                    row += [
                        len(mapped),
                        min(t - e.started for e in mapped) if mapped else NO_EVENT,
                        1.0 if any(e.coverage[s.pharmacy_id] in ("district", "province") for e in mapped) else 0.0,
                        float(np.log1p(sum(e.reports for e in mapped))),
                    ]
            assert len(row) == len(names)
            inside = i < n
            actual = s.qty[i] if inside else np.nan
            out_flag = bool(s.stockout[i]) if inside else False
            out["X"].append(row)
            out["ratio"].append(np.nan if (not inside or out_flag) else actual / level)
            out["level"].append(level)
            out["actual"].append(actual)
            out["stockout"].append(out_flag)
            out["series_index"].append(si)
            out["day"].append(t)
            out["origin"].append(s.start + o)
            out["active"].append(active_ids)

    return Rows(
        X=np.asarray(out["X"], dtype=float).reshape(-1, len(names)),
        ratio=np.asarray(out["ratio"], dtype=float), level=np.asarray(out["level"], dtype=float),
        actual=np.asarray(out["actual"], dtype=float), stockout=np.asarray(out["stockout"], dtype=bool),
        series_index=np.asarray(out["series_index"], dtype=int), day=np.asarray(out["day"], dtype=int),
        origin=np.asarray(out["origin"], dtype=int), active_events=out["active"],
    )
