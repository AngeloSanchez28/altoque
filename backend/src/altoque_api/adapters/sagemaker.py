import json
from datetime import date, timedelta
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from altoque_api.config import get_settings
from altoque_api.schemas.errors import APIError
from altoque_api.schemas.forecasts import DailyForecastPoint, SkuForecast
from altoque_api.schemas.imports import SaleRecord


class SageMakerForecastAdapter:
    """Adapter for Amazon SageMaker Runtime Serverless Inference."""

    def __init__(
        self,
        *,
        endpoint_name: str,
        region_name: str,
        runtime_client: Any | None = None,
    ) -> None:
        self._endpoint_name = endpoint_name.strip()
        self._region_name = region_name
        self._client = runtime_client

    def _get_client(self) -> Any:
        if self._client is None:
            self._client = boto3.client("sagemaker-runtime", region_name=self._region_name)
        return self._client

    def predict_daily_demand(
        self,
        *,
        as_of: date,
        skus: list[str],
        sales_by_sku: dict[str, list[SaleRecord]],
    ) -> tuple[str, list[SkuForecast]]:
        if not self._endpoint_name:
            raise APIError(
                status_code=503,
                code="SAGEMAKER_UNAVAILABLE",
                message="El endpoint de SageMaker no esta configurado (SAGEMAKER_ENDPOINT_NAME).",
            )

        payload = {
            "as_of": as_of.isoformat(),
            "timezone": "America/Lima",
            "horizon_days": 3,
            "items": [
                {
                    "sku": sku,
                    "recent_daily_sales": [
                        {
                            "date": s.date.isoformat(),
                            "quantity": s.quantity,
                            "unit_price_cents": s.unit_price_cents,
                        }
                        for s in sales_by_sku.get(sku, [])
                    ],
                }
                for sku in skus
            ],
        }

        try:
            response = self._get_client().invoke_endpoint(
                EndpointName=self._endpoint_name,
                ContentType="application/json",
                Accept="application/json",
                Body=json.dumps(payload).encode("utf-8"),
            )
            raw_body = response["Body"].read()
            parsed = json.loads(raw_body.decode("utf-8"))
        except (
            ClientError,
            BotoCoreError,
            KeyError,
            UnicodeDecodeError,
            json.JSONDecodeError,
        ) as exc:
            raise APIError(
                status_code=503,
                code="SAGEMAKER_UNAVAILABLE",
                message="Error al invocar el endpoint de inferencia en Amazon SageMaker.",
            ) from exc

        model_version = str(parsed.get("model_version") or "").strip()
        raw_predictions = parsed.get("predictions")
        if not model_version or not isinstance(raw_predictions, list):
            raise APIError(
                status_code=503,
                code="SAGEMAKER_INVALID_RESPONSE",
                message="La respuesta de SageMaker no cumple el contrato de inferencia.",
            )

        expected_dates = {offset: as_of + timedelta(days=offset) for offset in (1, 2, 3)}
        forecasts: list[SkuForecast] = []
        for entry in raw_predictions:
            sku = str(entry.get("sku", "")).strip().upper()
            daily_raw = entry.get("daily_predictions", [])
            if not sku or len(daily_raw) != 3:
                raise APIError(
                    status_code=503,
                    code="SAGEMAKER_INVALID_RESPONSE",
                    message=f"Pronostico incompleto de SageMaker para SKU '{sku}'.",
                )
            points: list[DailyForecastPoint] = []
            for point in daily_raw:
                day_offset = int(point["day_offset"])
                if day_offset not in (1, 2, 3):
                    raise APIError(
                        status_code=503,
                        code="SAGEMAKER_INVALID_RESPONSE",
                        message="day_offset invalido en respuesta de SageMaker.",
                    )
                point_date = (
                    date.fromisoformat(point["date"])
                    if point.get("date")
                    else expected_dates[day_offset]
                )
                expected_units = max(0.0, float(point["expected_units"]))
                points.append(
                    DailyForecastPoint(
                        day_offset=day_offset,
                        date=point_date,
                        expected_units=expected_units,
                    )
                )
            points.sort(key=lambda p: p.day_offset)
            forecasts.append(
                SkuForecast(
                    sku=sku,
                    product_id=f"PROD-{sku}",
                    daily_predictions=points,
                    model_version=model_version,
                )
            )

        return model_version, forecasts


def get_sagemaker_adapter() -> SageMakerForecastAdapter:
    settings = get_settings()
    return SageMakerForecastAdapter(
        endpoint_name=settings.sagemaker_endpoint_name,
        region_name=settings.aws_region,
    )
