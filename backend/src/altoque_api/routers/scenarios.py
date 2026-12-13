from datetime import UTC, datetime
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends

from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.domain.optimizer import evaluate_discount_scenario, recommend_best_scenario
from altoque_api.schemas.errors import APIError, ErrorDetail
from altoque_api.schemas.scenarios import (
    InterventionRequest,
    InterventionResponse,
    RecommendationRequest,
    RecommendationResponse,
    ScenarioRequest,
    ScenarioResponse,
)

router = APIRouter(prefix="/v1", tags=["Scenarios", "Recommendations", "Interventions"])
RepoDep = Annotated[DynamoDBRepository, Depends(get_repository)]


def _load_lot_and_forecast(
    *, repo: DynamoDBRepository, business_id: str, lot_id: str, forecast_id: str
):
    forecast = repo.get_forecast(business_id=business_id, forecast_id=forecast_id)
    if forecast is None:
        raise APIError(
            status_code=404,
            code="FORECAST_NOT_FOUND",
            message=f"No se encontro el pronostico '{forecast_id}'.",
            details=[ErrorDetail(field="forecast_id", message="Pronostico inexistente")],
        )

    lot = repo.get_lot(business_id=business_id, lot_id=lot_id, as_of=forecast.as_of)
    if lot is None:
        raise APIError(
            status_code=404,
            code="LOT_NOT_FOUND",
            message=f"No se encontro el lote '{lot_id}'.",
            details=[ErrorDetail(field="lot_id", message="Lote inexistente")],
        )

    sku_lots = repo.list_lots(business_id=business_id, sku=lot.sku, as_of=forecast.as_of)
    return lot, sku_lots, forecast


@router.post("/scenarios", response_model=ScenarioResponse, status_code=201, tags=["Scenarios"])
async def simulate_scenario(
    payload: ScenarioRequest,
    repo: RepoDep,
) -> ScenarioResponse:
    lot, sku_lots, forecast = _load_lot_and_forecast(
        repo=repo,
        business_id=payload.business_id,
        lot_id=payload.lot_id,
        forecast_id=payload.forecast_id,
    )
    scenario = evaluate_discount_scenario(
        target_lot=lot,
        sku_lots=sku_lots,
        forecast=forecast,
        discount_pct=payload.discount_pct,
        demand_sensitivity=payload.demand_sensitivity,
        channel=payload.channel,
        intervention_cost_cents=payload.intervention_cost_cents,
    )
    repo.save_scenario(business_id=payload.business_id, scenario=scenario)
    return scenario


@router.post(
    "/recommendations",
    response_model=RecommendationResponse,
    status_code=200,
    tags=["Recommendations"],
)
async def create_recommendation(
    payload: RecommendationRequest,
    repo: RepoDep,
) -> RecommendationResponse:
    lot, sku_lots, forecast = _load_lot_and_forecast(
        repo=repo,
        business_id=payload.business_id,
        lot_id=payload.lot_id,
        forecast_id=payload.forecast_id,
    )
    recommendation = recommend_best_scenario(
        target_lot=lot,
        sku_lots=sku_lots,
        forecast=forecast,
        demand_sensitivity=payload.demand_sensitivity,
        intervention_cost_cents=payload.intervention_cost_cents,
    )
    for scenario in recommendation.scenarios:
        repo.save_scenario(business_id=payload.business_id, scenario=scenario)
    return recommendation


@router.post(
    "/interventions",
    response_model=InterventionResponse,
    status_code=201,
    tags=["Interventions"],
)
async def create_intervention(
    payload: InterventionRequest,
    repo: RepoDep,
) -> InterventionResponse:
    scenario = repo.get_scenario(
        business_id=payload.business_id,
        scenario_id=payload.scenario_id,
    )
    if scenario is None:
        raise APIError(
            status_code=404,
            code="SCENARIO_NOT_FOUND",
            message=f"No se encontro el escenario '{payload.scenario_id}'.",
            details=[ErrorDetail(field="scenario_id", message="Escenario inexistente")],
        )
    if not scenario.feasible:
        raise APIError(
            status_code=409,
            code="SCENARIO_INFEASIBLE",
            message="No se puede aprobar un escenario no factible (precio bajo costo).",
            details=[
                ErrorDetail(
                    field="scenario_id",
                    message=scenario.infeasibility_reason or "Escenario no factible",
                )
            ],
        )

    forecast = repo.get_forecast(
        business_id=payload.business_id,
        forecast_id=scenario.forecast_id,
    )
    intervention = InterventionResponse(
        intervention_id=f"int-{uuid4().hex[:12]}",
        scenario_id=scenario.scenario_id,
        lot_id=scenario.lot_id,
        status="approved",
        approved_at=datetime.now(UTC),
        model_version=forecast.model_version if forecast else None,
        scenario_type="hypothetical",
        approved_copy=payload.approved_copy,
        notes=payload.notes,
    )
    repo.save_intervention(business_id=payload.business_id, intervention=intervention)
    return intervention
