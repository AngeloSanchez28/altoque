from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends

from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.adapters.sagemaker import SageMakerForecastAdapter, get_sagemaker_adapter
from altoque_api.domain.fefo import compute_lot_risks_from_forecasts
from altoque_api.schemas.errors import APIError, ErrorDetail
from altoque_api.schemas.forecasts import ForecastRequest, ForecastResponse
from altoque_api.schemas.imports import SaleRecord

router = APIRouter(prefix="/v1", tags=["Forecasts"])
RepoDep = Annotated[DynamoDBRepository, Depends(get_repository)]
SageMakerDep = Annotated[SageMakerForecastAdapter, Depends(get_sagemaker_adapter)]


@router.post("/forecasts", response_model=ForecastResponse, status_code=201, tags=["Forecasts"])
async def create_forecast(
    payload: ForecastRequest,
    repo: RepoDep,
    sagemaker: SageMakerDep,
) -> ForecastResponse:
    lots = repo.list_lots(business_id=payload.business_id, as_of=payload.as_of)
    if payload.skus:
        target_skus = sorted(set(payload.skus))
        lots = [lot for lot in lots if lot.sku in target_skus]
    else:
        target_skus = sorted({lot.sku for lot in lots})

    if not target_skus:
        raise APIError(
            status_code=422,
            code="NO_SKUS_TO_FORECAST",
            message="No existen lotes o SKUs registrados para generar el pronostico.",
            details=[ErrorDetail(field="skus", message="Importe lotes antes de pronosticar")],
        )

    all_sales = repo.list_sales(business_id=payload.business_id)
    sales_by_sku: dict[str, list[SaleRecord]] = {sku: [] for sku in target_skus}
    for sale in all_sales:
        if sale.sku in sales_by_sku and sale.date <= payload.as_of:
            sales_by_sku[sale.sku].append(sale)

    model_version, sku_forecasts = sagemaker.predict_daily_demand(
        as_of=payload.as_of,
        skus=target_skus,
        sales_by_sku=sales_by_sku,
    )

    daily_points_by_sku = {sf.sku: sf.daily_predictions for sf in sku_forecasts}
    lot_risks = compute_lot_risks_from_forecasts(
        lots=lots,
        daily_points_by_sku=daily_points_by_sku,
        as_of=payload.as_of,
    )

    forecast_response = ForecastResponse(
        forecast_id=f"fc-{uuid4().hex[:12]}",
        business_id=payload.business_id,
        as_of=payload.as_of,
        timezone="America/Lima",
        horizon_days=3,
        model_version=model_version,
        forecasts=sku_forecasts,
        lot_risks=lot_risks,
    )
    repo.save_forecast(forecast_response)
    return forecast_response
