"""Tests for the physical fit check. The cases in fixtures/packing_cases.json are
also run against the database function (backend/test/warehouse/dimensions.test.mjs).
"""

import json
import unittest
from datetime import date, timedelta
from itertools import product
from pathlib import Path

from warehouse import spatial
from warehouse.packing import Carton, Shelf, StoredCartons, location_fit, orientations
from warehouse.spatial import BatchInput, LocationInput

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "packing_cases.json").read_text(encoding="utf-8"))
TODAY = date(2026, 10, 7)

SMALL = Carton(20, 15, 10, 1.2)
SHELF = Shelf(120, 80, 60, 150, 5)


def named_carton(name):
    return Carton(*FIXTURE["cartons"][name]) if name else None


def named_shelf(name):
    return Shelf(*FIXTURE["shelves"][name]) if name else None


class FitTests(unittest.TestCase):
    ATTRIBUTES = {
        "missing": "missing", "stockFits": "stock_fits", "usedLengthCm": "used_length_cm", "loadKg": "load_kg",
        "fitsEmpty": "fits_empty", "fitsNoClearance": "fits_no_clearance",
        "spaceRemaining": "space_remaining", "loadRemaining": "load_remaining",
    }

    def test_shared_cases(self):
        for case in FIXTURE["cases"]:
            stock = [StoredCartons(quantity, named_carton(name)) for quantity, name in case["stock"]]
            fit = location_fit(named_shelf(case["shelf"]), stock, named_carton(case["carton"]))
            for key, expected in case["expect"].items():
                with self.subTest(case=case["name"], figure=key):
                    self.assertEqual(getattr(fit, self.ATTRIBUTES[key]), expected)

    def test_empty_shelf_equals_the_floor_formula(self):
        for shelf, carton in product(
            [Shelf(120, 80, 60, 9999), Shelf(95, 60, 50, 9999), Shelf(33.5, 71.2, 40, 9999)],
            [Carton(20, 15, 10, 1), Carton(31, 17, 12.5, 1), Carton(40, 30, 30, 1, True)],
        ):
            expected = max(
                int(shelf.length_cm * 10) // o.length_mm
                * (int(shelf.width_cm * 10) // o.width_mm)
                * (int(shelf.height_cm * 10) // o.height_mm)
                for o in orientations(carton)
            )
            self.assertEqual(location_fit(shelf, [], carton).space_remaining, expected)

    def test_volume_alone_is_not_enough(self):
        # 8 litres of carton in a 96 litre shelf that is too shallow for it.
        shelf, carton = Shelf(120, 80, 10, 100), Carton(20, 20, 20, 1)
        self.assertFalse(location_fit(shelf, [], carton).fits_empty)

    def test_upright_cartons_keep_their_height_vertical(self):
        self.assertEqual(len(orientations(SMALL)), 6)
        upright = orientations(Carton(20, 15, 10, 1, True))
        self.assertEqual({o.height_mm for o in upright}, {100})
        self.assertTrue(all(o.upright for o in upright))

    def test_accepted_quantities_never_overfill(self):
        # Filling a mixed shelf to its stated limits keeps the stock fitting.
        cartons = [SMALL, Carton(30, 20, 15, 3.5), Carton(33.3, 21.7, 12.1, 2.345)]
        stored = []
        for carton in cartons * 3:
            fit = location_fit(SHELF, stored, carton)
            quantity = min(fit.space_remaining, fit.load_remaining, 15)
            stored.append(StoredCartons(quantity, carton))
            self.assertTrue(location_fit(SHELF, stored, None).stock_fits)


def batch(quantity=20, carton=SMALL, **overrides):
    return BatchInput(
        quantity=quantity, expiry_date=TODAY + timedelta(days=200), storage_condition="ambient", carton=carton, **overrides
    )


def location(code, shelf=SHELF, **overrides):
    values = dict(
        id=code, code=code, zone_type="storage", storage_condition="ambient", capacity_units=100, occupied_units=0,
        distance_to_dispatch_m=20, shelf=shelf,
    )
    values.update(overrides)
    return LocationInput(**values)


def reasons(result, code):
    return {c for r in result.rejected if r.location.code == code for c, _ in r.violations}


class PhysicalConstraintTests(unittest.TestCase):
    def recommend(self, batch_input, locations, **options):
        return spatial.recommend(batch_input, locations, TODAY, **options)

    def test_locations_the_carton_does_not_fit_are_rejected(self):
        big = Carton(60, 40, 35, 18)
        result = self.recommend(batch(1, big), [
            location("OK"),
            location("SHALLOW", Shelf(120, 80, 30, 150)),
            location("CLEARANCE", Shelf(60, 40, 38, 150, 5)),
        ])
        self.assertEqual([c.location.code for c in result.ranked], ["OK"])
        self.assertEqual(reasons(result, "SHALLOW"), {"carton_size"})
        self.assertEqual(reasons(result, "CLEARANCE"), {"clearance"})

    def test_rotation_is_used_unless_the_carton_must_stay_upright(self):
        low = location("LOW", Shelf(120, 80, 15, 150))
        rotated = self.recommend(batch(1, Carton(12, 10, 30, 1)), [low])
        self.assertFalse(rotated.ranked[0].fit.orientation.upright)
        upright = self.recommend(batch(1, Carton(12, 10, 30, 1, True)), [low])
        self.assertEqual(reasons(upright, "LOW"), {"carton_size"})

    def test_space_and_weight_limits(self):
        result = self.recommend(batch(60), [
            location("SPACE", Shelf(40, 40, 40, 500)),
            location("WEIGHT", Shelf(120, 80, 60, 50)),
            location("FULL", occupied_units=40, stored=(StoredCartons(20, Carton(40, 40, 30, 1)),)),
            location("OK"),
        ])
        self.assertEqual([c.location.code for c in result.ranked], ["OK"])
        self.assertEqual(reasons(result, "SPACE"), {"space"})
        self.assertEqual(reasons(result, "WEIGHT"), {"weight"})
        self.assertIn("space", reasons(result, "FULL"))

    def test_logical_capacity_still_applies(self):
        result = self.recommend(batch(20), [location("L", capacity_units=10)])
        self.assertEqual(reasons(result, "L"), {"capacity"})

    def test_unmeasured_locations_are_labelled_and_ranked_last(self):
        result = self.recommend(batch(), [location("PLAIN", shelf=None, distance_to_dispatch_m=1), location("MEASURED")])
        self.assertEqual([c.location.code for c in result.ranked], ["MEASURED", "PLAIN"])
        self.assertEqual([c.fit.is_validated for c in result.ranked], [True, False])
        self.assertIn("Not physically checked", result.ranked[1].reasons[-1])

    def test_measurements_can_be_required(self):
        result = self.recommend(batch(), [location("PLAIN", shelf=None)], require_measurements=True)
        self.assertEqual(reasons(result, "PLAIN"), {"not_measured"})
        result = self.recommend(batch(carton=None), [location("MEASURED")], require_measurements=True)
        self.assertEqual(reasons(result, "MEASURED"), {"not_measured"})

    def test_capacity_fit_uses_the_tightest_limit(self):
        # Load limit 48 kg / 1.2 kg = 40 cartons, although 100 units are free.
        result = self.recommend(batch(20), [location("L", Shelf(120, 80, 60, 48))])
        self.assertEqual(result.ranked[0].room, 40)
        self.assertAlmostEqual(result.ranked[0].factors["capacity_fit"], 0.5)
        self.assertIn("limited by the load", result.ranked[0].reasons[1])

    def test_split_suggestions_cover_the_quantity(self):
        result = self.recommend(batch(150), [
            location("A"), location("B", Shelf(120, 80, 60, 72)), location("C", capacity_units=20),
            location("COLD", storage_condition="refrigerated"),
        ])
        self.assertEqual(result.ranked, [])
        self.assertEqual([(s.location.code, s.units) for s in result.split], [("A", 100), ("B", 50)])
        too_much = self.recommend(batch(500), [location("A"), location("C", capacity_units=20)])
        self.assertIn("together have room for 120", too_much.message)

    def test_changed_measurements_change_the_recommendation(self):
        locations = [location("NEAR", distance_to_dispatch_m=5), location("FAR", Shelf(150, 100, 80, 250, 5))]
        small = self.recommend(batch(20), locations)
        self.assertEqual(len(small.ranked), 2)
        large = self.recommend(batch(20, Carton(40, 30, 25, 9)), locations)
        self.assertEqual([c.location.code for c in large.ranked], ["FAR"])


if __name__ == "__main__":
    unittest.main()
