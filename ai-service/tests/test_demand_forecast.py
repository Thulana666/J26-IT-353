"""Leakage and integrity checks for Component 1 demand forecasting."""

import unittest
from datetime import date

import numpy as np

from demand_forecast.features import Event, Series, build_rows
from demand_forecast.models import holt_winters, metrics, moving_average, seasonal_naive
from demand_forecast.simulate import simulate

START = date(2026, 1, 5).toordinal()   # a Monday


def make_series(n=90, seed=0, stockout_days=()):
    rng = np.random.default_rng(seed)
    qty = rng.poisson(10, n).astype(float)
    stock = np.zeros(n, dtype=bool)
    stock[list(stockout_days)] = True
    qty[stock] = 0
    return Series("ph1", "med1", "Oral rehydration salts", START, qty, stock, "synthetic_seed")


def event(started_offset, known_offset, subject="flood", scope="district"):
    return Event(f"e{started_offset}", subject, START + started_offset, START + known_offset, 3,
                 frozenset({"Oral rehydration salts"}), {"ph1": scope})


class FeatureLeakageTests(unittest.TestCase):
    def test_features_ignore_demand_after_the_origin(self):
        s = make_series()
        rows = build_rows([s], [], 7, "history", [], {"med1": 0})
        s2 = make_series()
        s2.qty[80:] += 500     # change only the future of a target at day 80 (origin 73)
        rows2 = build_rows([s2], [], 7, "history", [], {"med1": 0})
        target = START + 80
        i = int(np.flatnonzero(rows.day == target)[0])
        np.testing.assert_array_equal(rows.X[i], rows2.X[i])
        self.assertEqual(rows.origin[i], target - 7)

    def test_event_not_used_before_it_is_known(self):
        s = make_series()
        e = event(started_offset=60, known_offset=70)
        rows = build_rows([s], [e], 7, "events_full", ["flood"], {"med1": 0})
        before = int(np.flatnonzero(rows.day == START + 75)[0])   # origin 68 < known 70
        after = int(np.flatnonzero(rows.day == START + 78)[0])    # origin 71 >= known 70
        self.assertEqual(rows.active_events[before], [])
        self.assertEqual(rows.active_events[after], ["e60"])

    def test_stockout_targets_are_excluded(self):
        s = make_series(stockout_days=[50, 51])
        rows = build_rows([s], [], 7, "history", [], {"med1": 0})
        self.assertTrue(np.isnan(rows.ratio[rows.day == START + 50]).all())
        self.assertTrue(rows.stockout[rows.day == START + 51].all())

    def test_future_rows_have_no_actuals(self):
        s = make_series()
        rows = build_rows([s], [], 7, "history", [], {"med1": 0}, targets_beyond_history=7)
        future = rows.day > s.end
        self.assertEqual(int(future.sum()), 7)
        self.assertTrue(np.isnan(rows.actual[future]).all())
        self.assertTrue((rows.origin[future] == s.end).all())


class BaselineTests(unittest.TestCase):
    def test_baselines_use_only_history(self):
        s = make_series()
        rows = build_rows([s], [], 7, "history", [], {"med1": 0})
        a = np.concatenate([seasonal_naive([s], rows), moving_average([s], rows), holt_winters([s], rows, 0.2, 0.1)])
        s.qty[85:] = 1000      # targets at day >= 85 have origins <= 82 except the last few
        rows_late = rows.day <= START + 84
        b = np.concatenate([seasonal_naive([s], rows), moving_average([s], rows), holt_winters([s], rows, 0.2, 0.1)])
        mask = np.tile(rows_late, 3)
        np.testing.assert_allclose(a[mask], b[mask])

    def test_metrics_skip_masked_rows(self):
        m = metrics(np.array([1.0, 2.0, 0.0]), np.array([1.0, 4.0, 9.0]), np.array([True, True, False]), 1.0)
        self.assertEqual(m["n"], 2)
        self.assertAlmostEqual(m["mae"], 1.0)
        self.assertAlmostEqual(m["wape"], 2 / 3)


class SimulationTests(unittest.TestCase):
    def test_original_series_unchanged_and_s0_is_identity(self):
        s = make_series()
        original = s.qty.copy()
        e = event(30, 31)
        sim, ups, extra = simulate([s], [e], "S1_strong", seed=13)
        np.testing.assert_array_equal(s.qty, original)
        self.assertGreater(extra[0].sum(), 0)
        self.assertEqual(sim[0].provenance, "simulated:S1_strong")
        sim0, _, extra0 = simulate([s], [e], "S0_none", seed=13)
        np.testing.assert_array_equal(sim0[0].qty, original)
        self.assertEqual(extra0[0].sum(), 0)

    def test_effect_only_inside_the_response_window_and_not_on_stockouts(self):
        s = make_series(stockout_days=[35])
        _, ups, extra = simulate([s], [event(30, 31)], "S1_strong", seed=1)
        self.assertEqual(ups[0][:30].sum(), 0)
        self.assertEqual(ups[0][58:].sum(), 0)
        self.assertEqual(extra[0][35], 0)

    def test_local_only_scenario_ignores_national_reports(self):
        s = make_series()
        _, ups, _ = simulate([s], [event(30, 31, scope="national")], "S4_local_strong", seed=1)
        self.assertEqual(ups[0].sum(), 0)


if __name__ == "__main__":
    unittest.main()
