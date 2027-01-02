"""HTTP API for Component 1 demand forecasting (inference only; stateless)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from . import service

router = APIRouter(prefix="/demand-forecast", tags=["demand-forecast"])


class PredictRequest(BaseModel):
    # Same shape as backend/src/forecasting/prepare.js loadDataset(): series, events, medicines.
    dataset: dict
    horizon_days: int = Field(default=30, ge=1, le=90)


@router.get("/status")
def status() -> dict:
    """Loaded model version, training data provenance and the evaluation on the original data. 501 if none."""
    try:
        return service.status()
    except service.NotConfigured as error:
        raise HTTPException(status_code=501, detail={"reason": "model_not_configured", "message": str(error)}) from error


@router.post("/predict")
def predict(request: PredictRequest) -> dict:
    """Daily normal (history-only) and event-aware forecasts for the next `horizon_days` days of every series."""
    try:
        return service.predict(request.dataset, request.horizon_days)
    except service.NotConfigured as error:
        raise HTTPException(status_code=501, detail={"reason": "model_not_configured", "message": str(error)}) from error
    except (KeyError, ValueError) as error:
        raise HTTPException(status_code=422, detail={"reason": "invalid_input", "message": str(error)}) from error
