"""Controlled simulation: a COPY of the synthetic demand with known, documented
event effects added, to test whether the event-aware model can recover them.

What this can show: whether the method detects an event effect of a known
size and shape. What it cannot show: that real Sri Lankan demand reacts to
events like this. The response table below is a researcher-chosen scenario,
not an estimate. The source series are never modified.

Effect for one event on one medicine category:
    uplift(d) = peak * scope_weight * shape(d - lag)
where d is days since the event started and shape ramps up over 7 days,
holds for 7 days and decays over 14 days (28 days in total). Overlapping
events take the maximum uplift, not the sum. Extra units on a day are drawn
from Poisson(base_units * uplift), so the effect is noisy like real demand.
Stock-out days are left unchanged (nothing could be sold).
"""

from __future__ import annotations

import copy

import numpy as np

from .features import Event, Series

# Peak relative uplift by event subject and medicine category.
# The flood -> "Respiratory medicines" row is deliberately NOT in the
# event-to-medicine reference map, to test learning without that prior.
RESPONSES = {
    "dengue": {"Antipyretics and analgesics": 0.60, "Oral rehydration salts": 0.40, "IV fluids": 0.50},
    "flood": {"Oral rehydration salts": 0.45, "Antibiotics": 0.35, "Antipyretics and analgesics": 0.20,
              "Respiratory medicines": 0.30},
    "landslide": {"Antipyretics and analgesics": 0.15},
    "cyclone / storm": {"Antipyretics and analgesics": 0.15},
}
SCOPE_WEIGHT = {"district": 1.0, "province": 0.7, "national": 0.4}

SCENARIOS = {
    "S0_none": {"scale": 0.0, "lag": 0, "about": "No injected effect (original synthetic demand). Negative control."},
    "S1_strong": {"scale": 1.0, "lag": 0, "about": "Full response, starting when the event starts."},
    "S2_moderate_delayed": {"scale": 0.5, "lag": 7, "about": "Half response, starting 7 days after the event."},
    "S3_weak": {"scale": 0.2, "lag": 0, "about": "One-fifth response: near the noise level."},
    "S4_local_strong": {"scale": 1.0, "lag": 0, "scope_weight": {"district": 1.0, "province": 0.7, "national": 0.0},
                        "about": "Full response to district/province events only; national reports have no effect."},
}


def shape(d: int) -> float:
    if d < 0:
        return 0.0
    if d < 7:
        return (d + 1) / 7
    if d < 14:
        return 1.0
    if d < 28:
        return (28 - d) / 14
    return 0.0


def uplift_matrix(series: list[Series], events: list[Event], scale: float, lag: int,
                  scope_weight: dict | None = None) -> list[np.ndarray]:
    """True injected relative uplift per series and day (max over events)."""
    weights = scope_weight or SCOPE_WEIGHT
    out = []
    for s in series:
        up = np.zeros(len(s.qty))
        response_by_subject = {subj: r.get(s.category, 0.0) for subj, r in RESPONSES.items()}
        for e in events:
            peak = response_by_subject.get(e.subject, 0.0)
            scope = e.coverage.get(s.pharmacy_id)
            if not peak or not scope:
                continue
            for i in range(len(up)):
                v = scale * peak * weights[scope] * shape(s.start + i - e.started - lag)
                if v > up[i]:
                    up[i] = v
        out.append(up)
    return out


def simulate(series: list[Series], events: list[Event], scenario: str, seed: int):
    """Return (simulated copy of the series, true uplift per series, extra units per series)."""
    cfg = SCENARIOS[scenario]
    rng = np.random.default_rng(seed)
    ups = uplift_matrix(series, events, cfg["scale"], cfg["lag"], cfg.get("scope_weight"))
    sim, extra_all = [], []
    for s, up in zip(series, ups):
        c = copy.deepcopy(s)
        lam = np.where(c.stockout, 0.0, c.qty * up)
        extra = rng.poisson(lam).astype(float)
        c.qty = c.qty + extra
        c.provenance = f"simulated:{scenario}"
        sim.append(c)
        extra_all.append(extra)
    return sim, ups, extra_all
