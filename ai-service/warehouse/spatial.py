"""Storage-location recommendation for an incoming or re-slotted batch.

Method: rule-based multi-criteria scoring. It is a transparent heuristic
(no trained model); the weights are explicit and can be tuned, and the
module can later be replaced by a learned or optimisation-based allocator
behind the same interface.

1. Hard constraints remove locations that may not hold the batch. They
   mirror the checks in the database function record_inventory_movement(),
   which stays the final guard:
     - location active
     - zone storage condition equals the medicine's (ambient/cool/refrigerated/frozen)
     - controlled medicines only in secure zones
     - quarantined, recalled or expired batches only in quarantine zones,
       and active batches never in them
     - enough free logical capacity (units) for the whole quantity
     - the cartons physically fit: size in a permitted orientation, clearance,
       shelf space next to the stock already there, and load limit (packing.py)
   Medicines or locations without measurements cannot be checked. They are
   labelled "not_validated" and listed after the checked ones, or rejected when
   the warehouse requires measurements.
2. Every remaining location gets four factor scores in [0, 1]:
     expiry_accessibility  short-dated stock in easy-to-reach locations near
                           dispatch, long-dated stock deeper in the rack
                           (supports FEFO picking)
     capacity_fit          best fit: prefer locations the batch fills well,
                           keeping large free locations for large batches. Free
                           room is the smallest of the units, shelf space and
                           load still available
     consolidation         keep a medicine together, avoid mixing medicines
                           in one location (picking errors)
     zone_efficiency       don't use scarce secure storage for non-controlled stock
3. score = 100 * sum(weight * factor); ties go to the location nearer dispatch.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from .packing import Carton, Fit, Shelf, StoredCartons, location_fit

ALGORITHM_NAME = "weighted-multi-criteria"
ALGORITHM_VERSION = "2.0"

DEFAULT_WEIGHTS = {
    "expiry_accessibility": 0.40,
    "capacity_fit": 0.25,
    "consolidation": 0.25,
    "zone_efficiency": 0.10,
}

ACCESSIBILITY_SCORE = {"high": 1.0, "medium": 0.6, "low": 0.2}

# Urgency is 1 at or below the critical threshold and falls linearly to 0
# at this many days to expiry.
URGENCY_HORIZON_DAYS = 365

QUARANTINE_STATUSES = ("quarantined", "recalled")

# Rejections that a smaller quantity could avoid.
AMOUNT_VIOLATIONS = {"capacity", "space", "weight"}
MAX_SPLIT_SUGGESTIONS = 10

MISSING_LABELS = {
    "location": "the shelf has no measurements",
    "carton": "this medicine has no carton measurements",
    "stock": "other stock on the shelf has no carton measurements",
}


@dataclass(frozen=True)
class Thresholds:
    near_expiry_days: int = 90
    critical_expiry_days: int = 30


@dataclass(frozen=True)
class BatchInput:
    quantity: int
    expiry_date: date
    storage_condition: str
    is_controlled: bool = False
    status: str = "active"
    batch_id: str | None = None
    medicine_id: str | None = None
    carton: Carton | None = None


@dataclass(frozen=True)
class LocationInput:
    id: str
    code: str
    zone_type: str
    storage_condition: str
    capacity_units: int
    occupied_units: int
    is_secure: bool = False
    is_active: bool = True
    accessibility: str = "medium"
    distance_to_dispatch_m: float = 0.0
    level: int = 1
    zone_code: str | None = None
    rack_code: str | None = None
    same_batch_units: int = 0
    same_medicine_units: int = 0
    other_medicine_units: int = 0
    same_medicine_in_rack: bool = False
    shelf: Shelf | None = None
    stored: tuple[StoredCartons, ...] = ()

    @property
    def available_units(self) -> int:
        return self.capacity_units - self.occupied_units


@dataclass
class Candidate:
    location: LocationInput
    score: float
    factors: dict[str, float]
    reasons: list[str]
    fit: Fit
    # Units the location can still take: the tightest of units, space and load.
    room: int
    rank: int = 0


@dataclass
class Rejection:
    location: LocationInput
    # (code, message) pairs, e.g. ("capacity", "Only 10 unit(s) free; 40 needed").
    violations: list[tuple[str, str]]


@dataclass(frozen=True)
class SplitSuggestion:
    location: LocationInput
    units: int
    max_units: int


@dataclass
class Recommendation:
    days_to_expiry: int
    expiry_status: str
    urgency: float
    requires_quarantine: bool
    weights: dict[str, float]
    ranked: list[Candidate] = field(default_factory=list)
    rejected: list[Rejection] = field(default_factory=list)
    # For a manual split when no single location takes the whole quantity.
    split: list[SplitSuggestion] = field(default_factory=list)
    message: str | None = None


def expiry_status(days_to_expiry: int, thresholds: Thresholds) -> str:
    if days_to_expiry < 0:
        return "expired"
    if days_to_expiry <= thresholds.critical_expiry_days:
        return "critical"
    if days_to_expiry <= thresholds.near_expiry_days:
        return "near_expiry"
    return "ok"


def urgency(days_to_expiry: int, thresholds: Thresholds) -> float:
    critical = thresholds.critical_expiry_days
    if days_to_expiry <= critical:
        return 1.0
    horizon = max(URGENCY_HORIZON_DAYS, thresholds.near_expiry_days + 1)
    if days_to_expiry >= horizon:
        return 0.0
    return (horizon - days_to_expiry) / (horizon - critical)


def requires_quarantine(batch: BatchInput, today: date) -> bool:
    return batch.status in QUARANTINE_STATUSES or batch.expiry_date < today


def normalize_weights(weights: dict[str, float] | None) -> dict[str, float]:
    merged = {**DEFAULT_WEIGHTS, **(weights or {})}
    unknown = set(merged) - set(DEFAULT_WEIGHTS)
    if unknown:
        raise ValueError(f"Unknown weight(s): {', '.join(sorted(unknown))}")
    if any(value < 0 for value in merged.values()):
        raise ValueError("Weights must not be negative")
    total = sum(merged.values())
    if total <= 0:
        raise ValueError("At least one weight must be positive")
    return {name: value / total for name, value in merged.items()}


def room_for(location: LocationInput, fit: Fit) -> int:
    """Units the location can still take: the tightest of units, space and load."""
    limits = [location.available_units, fit.space_remaining, fit.load_remaining]
    return max(min(limit for limit in limits if limit is not None), 0)


def missing_text(fit: Fit) -> str:
    return " and ".join(MISSING_LABELS[item] for item in fit.missing)


def physical_violations(batch: BatchInput, fit: Fit, require_measurements: bool) -> list[tuple[str, str]]:
    violations = []
    if fit.space_remaining is not None:
        size = batch.carton.describe()
        if not fit.fits_empty:
            if fit.fits_no_clearance:
                violations.append(("clearance", f"Carton ({size}) only fits without the required clearance"))
            else:
                upright = " while kept upright" if batch.carton.upright_only else ""
                violations.append(("carton_size", f"Carton ({size}) does not fit in any permitted orientation{upright}"))
        elif fit.space_remaining < batch.quantity:
            violations.append((
                "space",
                f"Shelf space for only {fit.space_remaining} more carton(s) of {size}; {batch.quantity} needed",
            ))
        if fit.load_remaining < batch.quantity:
            violations.append((
                "weight",
                f"Load limit allows only {fit.load_remaining} more carton(s) of {batch.carton.weight_kg:g} kg; "
                f"{batch.quantity} needed",
            ))
    if fit.missing and require_measurements:
        violations.append(("not_measured", f"Cannot be physically checked: {missing_text(fit)}"))
    return violations


def hard_constraint_violations(
    batch: BatchInput, location: LocationInput, quarantine: bool, fit: Fit, require_measurements: bool = False
) -> list[tuple[str, str]]:
    violations = []
    if not location.is_active:
        violations.append(("inactive", "Location is inactive"))
    if location.storage_condition != batch.storage_condition:
        violations.append((
            "storage_condition",
            f"Needs {batch.storage_condition} storage; zone is {location.storage_condition}",
        ))
    if batch.is_controlled and not location.is_secure:
        violations.append(("security", "Controlled medicine needs a secure zone"))
    if quarantine and location.zone_type != "quarantine":
        violations.append(("zone_type", "Quarantined, recalled or expired stock must go to a quarantine zone"))
    if not quarantine and location.zone_type == "quarantine":
        violations.append(("zone_type", "Quarantine zones only hold quarantined, recalled or expired stock"))
    if location.available_units < batch.quantity:
        violations.append((
            "capacity",
            f"Only {max(location.available_units, 0)} unit(s) free; {batch.quantity} needed",
        ))
    return violations + physical_violations(batch, fit, require_measurements)


def accessibility_score(location: LocationInput, max_distance: float) -> float:
    """How easy the location is to reach: shelf accessibility and distance to dispatch."""
    access = ACCESSIBILITY_SCORE.get(location.accessibility, ACCESSIBILITY_SCORE["medium"])
    proximity = 1.0 - location.distance_to_dispatch_m / max_distance if max_distance > 0 else 1.0
    return 0.6 * access + 0.4 * proximity


def consolidation_score(location: LocationInput) -> tuple[float, str]:
    if location.other_medicine_units > 0:
        return 0.1, "Shares the location with other medicines (higher risk of picking errors)"
    if location.same_batch_units > 0:
        return 1.0, "Tops up stock of the same batch"
    if location.same_medicine_units > 0:
        return 0.6, "Holds another batch of the same medicine; keep batch labels distinct"
    if location.same_medicine_in_rack:
        return 0.9, "Empty location in a rack that already holds this medicine"
    return 0.5, "Empty location"


def _score(
    batch: BatchInput,
    location: LocationInput,
    fit: Fit,
    batch_urgency: float,
    days_to_expiry: int,
    max_distance: float,
    weights: dict[str, float],
) -> Candidate:
    access = accessibility_score(location, max_distance)
    consolidation, consolidation_reason = consolidation_score(location)
    room = room_for(location, fit)
    factors = {
        "expiry_accessibility": 1.0 - abs(batch_urgency - access),
        "capacity_fit": batch.quantity / room,
        "consolidation": consolidation,
        # Secure storage is scarce; secure quarantine areas are normal.
        "zone_efficiency": 0.0
        if location.is_secure and location.zone_type == "storage" and not batch.is_controlled
        else 1.0,
    }
    score = 100.0 * sum(weights[name] * value for name, value in factors.items())

    if batch_urgency >= 0.6 and access >= 0.6:
        expiry_reason = (
            f"Expires in {days_to_expiry} days: easy-to-reach location "
            f"{location.distance_to_dispatch_m:g} m from dispatch, so it is picked first"
        )
    elif batch_urgency <= 0.4 and access <= 0.6:
        expiry_reason = f"{days_to_expiry} days of shelf life: a deeper location keeps prime slots for short-dated stock"
    else:
        expiry_reason = (
            f"Expiry urgency {batch_urgency:.2f} vs accessibility {access:.2f} "
            f"({location.accessibility}, {location.distance_to_dispatch_m:g} m from dispatch)"
        )
    if room == location.available_units:
        limit = ""
    else:
        limit = ", limited by the load" if fit.load_remaining == room else ", limited by the shelf space"
    reasons = [
        expiry_reason,
        f"Uses {factors['capacity_fit']:.0%} of the free space "
        f"(room for {room - batch.quantity} more unit(s) afterwards{limit})",
        consolidation_reason,
    ]
    if factors["zone_efficiency"] == 0.0:
        reasons.append("Uses scarce secure-zone space for a non-controlled medicine")
    if fit.missing:
        reasons.append(f"Not physically checked: {missing_text(fit)}")

    return Candidate(
        location=location,
        score=round(score, 1),
        factors={name: round(value, 3) for name, value in factors.items()},
        reasons=reasons,
        fit=fit,
        room=room,
    )


def suggest_split(quantity: int, options: list[tuple[LocationInput, int]]) -> list[SplitSuggestion]:
    """Fewest locations that together take the quantity, fullest use first."""
    suggestions = []
    left = quantity
    for location, room in sorted(options, key=lambda o: (-o[1], o[0].distance_to_dispatch_m, o[0].code)):
        if left <= 0 or len(suggestions) == MAX_SPLIT_SUGGESTIONS:
            break
        suggestions.append(SplitSuggestion(location, min(room, left), room))
        left -= room
    return suggestions


def recommend(
    batch: BatchInput,
    locations: list[LocationInput],
    today: date,
    thresholds: Thresholds = Thresholds(),
    weights: dict[str, float] | None = None,
    require_measurements: bool = False,
) -> Recommendation:
    """Ranks every feasible location (best first) and lists the rejected ones."""
    normalized = normalize_weights(weights)
    days_to_expiry = (batch.expiry_date - today).days
    batch_urgency = urgency(days_to_expiry, thresholds)
    quarantine = requires_quarantine(batch, today)

    feasible: list[tuple[LocationInput, Fit]] = []
    rejected: list[Rejection] = []
    split_options: list[tuple[LocationInput, int]] = []
    for location in locations:
        fit = location_fit(location.shelf, location.stored, batch.carton)
        violations = hard_constraint_violations(batch, location, quarantine, fit, require_measurements)
        if not violations:
            feasible.append((location, fit))
            continue
        rejected.append(Rejection(location, violations))
        room = room_for(location, fit)
        if room > 0 and {code for code, _ in violations} <= AMOUNT_VIOLATIONS:
            split_options.append((location, room))

    max_distance = max((loc.distance_to_dispatch_m for loc, _ in feasible), default=0.0)
    ranked = [
        _score(batch, location, fit, batch_urgency, days_to_expiry, max_distance, normalized)
        for location, fit in feasible
    ]
    # Physically checked locations first; an unchecked one is never preferred to them.
    ranked.sort(
        key=lambda c: (not c.fit.is_validated, -c.score, c.location.distance_to_dispatch_m, c.location.code)
    )
    for index, candidate in enumerate(ranked, start=1):
        candidate.rank = index

    message = None
    split: list[SplitSuggestion] = []
    if not ranked:
        if split_options:
            split = suggest_split(batch.quantity, split_options)
            message = (
                f"No single compatible location can hold {batch.quantity} unit(s); the largest has "
                f"{split[0].max_units} free. Split the batch across locations."
            )
            total = sum(room for _, room in split_options)
            if total < batch.quantity:
                message += f" All compatible locations together have room for {total}."
        else:
            message = "No compatible location in this warehouse (see the rejected locations)."

    return Recommendation(
        days_to_expiry=days_to_expiry,
        expiry_status=expiry_status(days_to_expiry, thresholds),
        urgency=round(batch_urgency, 3),
        requires_quarantine=quarantine,
        weights={name: round(value, 4) for name, value in normalized.items()},
        ranked=ranked,
        rejected=rejected,
        split=split,
        message=message,
    )
