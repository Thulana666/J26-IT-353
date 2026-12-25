"""Do the cartons physically fit on the shelf?

A grid heuristic, not exact 3D packing. Cartons of one size stand in one
orientation in rows, columns and layers:

    capacity = floor(L / l) * floor(W / w) * floor((H - clearance) / h)

for the best permitted orientation (l, w, h). Different carton sizes never share
a cross-section: each takes its own full-width slices along the shelf length.
Every arrangement accepted here can really be built (existing cartons may have
to be pushed together); a mixed load that clever packing could still fit may be
refused.

The database repeats the same rules as the final guard: keep in step with
warehouse_location_fit() in
supabase/migrations/20261225000000_warehouse_physical_dimensions.sql. Both are
checked against tests/fixtures/packing_cases.json.
"""

from __future__ import annotations

from dataclasses import dataclass, field


def _units(value: float, per_unit: int) -> int:
    """Whole millimetres or grams, so that divisions are exact."""
    return round(value * per_unit)


@dataclass(frozen=True)
class Carton:
    length_cm: float
    width_cm: float
    height_cm: float
    weight_kg: float
    # The height must stay vertical ("this way up").
    upright_only: bool = False

    @property
    def size_mm(self) -> tuple[int, int, int]:
        return _units(self.length_cm, 10), _units(self.width_cm, 10), _units(self.height_cm, 10)

    @property
    def weight_g(self) -> int:
        return _units(self.weight_kg, 1000)

    def describe(self) -> str:
        return f"{self.length_cm:g} x {self.width_cm:g} x {self.height_cm:g} cm"


@dataclass(frozen=True)
class Shelf:
    length_cm: float
    width_cm: float
    height_cm: float
    max_load_kg: float
    # Free height to keep above the top carton.
    clearance_cm: float = 0.0


@dataclass(frozen=True)
class StoredCartons:
    quantity: int
    carton: Carton | None  # None: this medicine's carton is not measured


@dataclass(frozen=True)
class Orientation:
    """How a carton stands: its extent along the shelf length, width and height."""

    length_mm: int
    width_mm: int
    height_mm: int
    upright: bool


@dataclass
class Fit:
    # What is not measured: 'location', 'stock' (other cartons there), 'carton'.
    # Without 'stock' the figures below are upper bounds.
    missing: list[str] = field(default_factory=list)
    stock_fits: bool | None = None
    used_length_cm: float | None = None
    load_kg: float = 0.0
    # For the carton to add; None when it or the shelf is not measured.
    fits_empty: bool | None = None
    fits_no_clearance: bool | None = None
    space_remaining: int | None = None
    load_remaining: int | None = None
    orientation: Orientation | None = None

    @property
    def is_validated(self) -> bool:
        return not self.missing


def orientations(carton: Carton) -> list[Orientation]:
    """The axis-aligned orientations the carton may stand in (6, or 2 upright)."""
    l, w, h = carton.size_mm
    options = [
        Orientation(l, w, h, True),
        Orientation(l, h, w, False),
        Orientation(w, l, h, True),
        Orientation(w, h, l, False),
        Orientation(h, l, w, False),
        Orientation(h, w, l, False),
    ]
    return [o for o in options if o.upright or not carton.upright_only]


def _per_slice(orientation: Orientation, width_mm: int, height_mm: int) -> int:
    """Cartons in one full-width, full-height slice of the shelf."""
    return (max(width_mm, 0) // orientation.width_mm) * (max(height_mm, 0) // orientation.height_mm)


def _best(carton: Carton, length_mm: int, width_mm: int, height_mm: int) -> tuple[int, Orientation | None]:
    """Most cartons that stand in one orientation in the space, and that orientation."""
    best, chosen = 0, None
    for option in orientations(carton):
        count = _per_slice(option, width_mm, height_mm) * (max(length_mm, 0) // option.length_mm)
        if count > best:
            best, chosen = count, option
    return best, chosen


def _length_needed(carton: Carton, quantity: int, length_mm: int, width_mm: int, height_mm: int) -> int | None:
    """Shortest shelf length that takes the cartons; None if they do not fit at all."""
    needed = [
        -(-quantity // per_slice) * option.length_mm
        for option in orientations(carton)
        if (per_slice := _per_slice(option, width_mm, height_mm)) > 0 and option.length_mm <= length_mm
    ]
    return min(needed, default=None)


def location_fit(shelf: Shelf | None, stored: list[StoredCartons] | tuple[StoredCartons, ...], carton: Carton | None) -> Fit:
    """What the location physically holds and how many more of `carton` fit."""
    fit = Fit()
    if shelf is None:
        fit.missing.append("location")
    if carton is None:
        fit.missing.append("carton")

    groups: dict[tuple, int] = {}  # cartons of the same size and restriction share one block
    load_g = 0
    for item in stored:
        if item.quantity <= 0:
            continue
        if item.carton is None:
            if "stock" not in fit.missing:
                fit.missing.append("stock")
            continue
        load_g += item.quantity * item.carton.weight_g
        key = (item.carton.size_mm, item.carton.upright_only)
        groups[key] = groups.get(key, 0) + item.quantity
    fit.load_kg = load_g / 1000
    if shelf is None:
        return fit

    length, width = _units(shelf.length_cm, 10), _units(shelf.width_cm, 10)
    full_height = _units(shelf.height_cm, 10)
    height = full_height - _units(shelf.clearance_cm, 10)
    max_load_g = _units(shelf.max_load_kg, 1000)
    own_key = (carton.size_mm, carton.upright_only) if carton else None

    used = others = 0
    misfit = False
    for (size_mm, upright_only), quantity in groups.items():
        stored_carton = Carton(*(side / 10 for side in size_mm), weight_kg=0, upright_only=upright_only)
        needed = _length_needed(stored_carton, quantity, length, width, height)
        if needed is None:
            misfit, needed = True, length
        used += needed
        if (size_mm, upright_only) != own_key:
            others += needed
    fit.used_length_cm = used / 10
    fit.stock_fits = not misfit and used <= length and load_g <= max_load_g

    if carton is not None:
        fit.fits_empty = _best(carton, length, width, height)[0] > 0
        fit.fits_no_clearance = _best(carton, length, width, full_height)[0] > 0
        space, fit.orientation = _best(carton, length - others, width, height)
        fit.space_remaining = max(space - groups.get(own_key, 0), 0)
        fit.load_remaining = max(max_load_g - load_g, 0) // carton.weight_g
    return fit
