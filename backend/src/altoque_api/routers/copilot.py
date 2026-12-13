from typing import Annotated

from fastapi import APIRouter, Depends

from altoque_api.adapters.bedrock import BedrockCopilotAdapter, get_bedrock_adapter
from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.schemas.copilot import CopilotRequest, CopilotResponse
from altoque_api.schemas.errors import APIError, ErrorDetail

router = APIRouter(prefix="/v1", tags=["Copilot"])
RepoDep = Annotated[DynamoDBRepository, Depends(get_repository)]
BedrockDep = Annotated[BedrockCopilotAdapter, Depends(get_bedrock_adapter)]


@router.post("/copilot", response_model=CopilotResponse, status_code=200, tags=["Copilot"])
async def generate_copilot_plan(
    payload: CopilotRequest,
    repo: RepoDep,
    bedrock: BedrockDep,
) -> CopilotResponse:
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
            message="No se puede generar un plan de rescate para un escenario no factible.",
            details=[
                ErrorDetail(
                    field="scenario_id",
                    message=scenario.infeasibility_reason or "Escenario no factible",
                )
            ],
        )

    lot = repo.get_lot(business_id=payload.business_id, lot_id=scenario.lot_id)
    if lot is None:
        raise APIError(
            status_code=404,
            code="LOT_NOT_FOUND",
            message=f"No se encontro el lote '{scenario.lot_id}'.",
            details=[ErrorDetail(field="lot_id", message="Lote inexistente")],
        )

    return bedrock.generate_plan(scenario=scenario, lot=lot, tone=payload.tone)
