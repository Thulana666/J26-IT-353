"""HTTP API for warehouse spatial allocation (Component 3)."""

from __future__ import annotations

from collections import Counter
from datetime import date

from fastapi import APIRouter

from . import spatial
from .packing import Carton, Shelf, StoredCartons
from .schemas import (
    AlgorithmOut,
    BatchAssessmentOut,
    BatchIn,
    CandidateOut,
    CartonIn,
    LocationIn,
    OrientationOut,
    PhysicalFitOut,
    RecommendRequest,
    RecommendResponse,
    RejectedOut,
    SplitSuggestionOut,
    SummaryOut,
)

router = APIRouter(prefix="/warehouse", tags=["warehouse"])

# Factor names in API responses.
FACTOR_KEYS = {
    "expiry_accessibility": "expiryAccessibility",
    "capacity_fit": "capacityFit",
    "consolidation": "consolidation",
    "zone_efficiency": "zoneEfficiency",
}
# Rejected locations listed in a response (all are counted in the summary).
MAX_REJECTED_LISTED = 50


def _carton(carton: CartonIn | None) -> Carton | None:
    return Carton(**carton.model_dump()) if carton else None


def _batch(batch: BatchIn) -> spatial.BatchInput:
    return spatial.BatchInput(**batch.model_dump(exclude={"carton"}), carton=_carton(batch.carton))


def _location(location: LocationIn) -> spatial.LocationInput:
    return spatial.LocationInput(
        **location.model_dump(exclude={"shelf", "stored"}),
        shelf=Shelf(**location.shelf.model_dump()) if location.shelf else None,
        stored=tuple(StoredCartons(item.quantity, _carton(item.carton)) for item in location.stored),
    )


def _physical_out(candidate: spatial.Candidate, batch: spatial.BatchInput) -> PhysicalFitOut:
    fit, shelf = candidate.fit, candidate.location.shelf
    # The load is only known when every carton on the shelf is.
    load_after = fit.load_kg + batch.quantity * batch.carton.weight_kg if fit.is_validated else None
    return PhysicalFitOut(
        status="validated" if fit.is_validated else "not_validated",
        missing=fit.missing,
        orientation=OrientationOut(
            length_cm=fit.orientation.length_mm / 10,
            width_cm=fit.orientation.width_mm / 10,
            height_cm=fit.orientation.height_mm / 10,
            upright=fit.orientation.upright,
        )
        if fit.orientation
        else None,
        space_remaining=fit.space_remaining,
        load_remaining=fit.load_remaining,
        max_load_kg=shelf.max_load_kg if shelf else None,
        load_after_kg=round(load_after, 1) if load_after is not None else None,
        load_utilization_after_pct=round(100 * load_after / shelf.max_load_kg, 1) if load_after is not None else None,
    )


def _candidate_out(candidate: spatial.Candidate, batch: spatial.BatchInput) -> CandidateOut:
    location = candidate.location
    after = location.available_units - batch.quantity
    return CandidateOut(
        rank=candidate.rank,
        location_id=location.id,
        code=location.code,
        zone_code=location.zone_code,
        rack_code=location.rack_code,
        accessibility=location.accessibility,
        distance_to_dispatch_m=location.distance_to_dispatch_m,
        score=candidate.score,
        factors={FACTOR_KEYS[name]: value for name, value in candidate.factors.items()},
        reasons=candidate.reasons,
        available_units=location.available_units,
        available_after_units=after,
        utilization_after_pct=round(100 * (location.capacity_units - after) / location.capacity_units, 1),
        room_units=candidate.room,
        physical=_physical_out(candidate, batch),
    )


@router.post("/spatial/recommend", response_model=RecommendResponse)
def recommend(request: RecommendRequest) -> RecommendResponse:
    batch = _batch(request.batch)
    locations = [_location(location) for location in request.locations]
    weights = request.weights.model_dump() if request.weights else None

    result = spatial.recommend(
        batch=batch,
        locations=locations,
        today=request.today or date.today(),
        thresholds=spatial.Thresholds(**request.thresholds.model_dump()),
        weights=weights,
        require_measurements=request.require_measurements,
    )

    top = [_candidate_out(c, batch) for c in result.ranked[: request.limit]]
    reasons = Counter(code for rejection in result.rejected for code, _ in rejection.violations)
    return RecommendResponse(
        algorithm=AlgorithmOut(
            name=spatial.ALGORITHM_NAME,
            version=spatial.ALGORITHM_VERSION,
            description=(
                "Rule-based multi-criteria scoring: hard storage constraints and a "
                "physical fit check (grid heuristic, not exact 3D packing), then a weighted sum of "
                "expiry/accessibility match, capacity fit, consolidation and zone efficiency."
            ),
            weights={FACTOR_KEYS[name]: value for name, value in result.weights.items()},
        ),
        assessment=BatchAssessmentOut(
            days_to_expiry=result.days_to_expiry,
            expiry_status=result.expiry_status,
            urgency=result.urgency,
            requires_quarantine=result.requires_quarantine,
        ),
        recommended=top[0] if top else None,
        alternatives=top[1:],
        rejected=[
            RejectedOut(
                location_id=r.location.id,
                code=r.location.code,
                zone_code=r.location.zone_code,
                reasons=[message for _, message in r.violations],
            )
            for r in result.rejected[:MAX_REJECTED_LISTED]
        ],
        split_suggestions=[
            SplitSuggestionOut(
                location_id=s.location.id,
                code=s.location.code,
                zone_code=s.location.zone_code,
                units=s.units,
                max_units=s.max_units,
            )
            for s in result.split
        ],
        summary=SummaryOut(
            candidates=len(locations),
            feasible=len(result.ranked),
            rejected_by_reason=dict(reasons),
        ),
        message=result.message,
    )
