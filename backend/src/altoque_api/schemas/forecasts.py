from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from altoque_api.schemas.catalog import AnalysisStatus, normalize_business_id, normalize_sku


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_id: str = Field(default="BIZ-DEMO-01", min_length=1, max_length=64)
    as_of: date
    horizon_days: Literal[3] = 3
    skus: list[str] | None = None

    @field_validator("business_id")
    @classmethod
    def _validate_business_id(cls, value: str) -> str:
        return normalize_business_id(value)

    @field_validator("skus")
    @classmethod
    def _validate_skus(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return [normalize_sku(sku) for sku in value]


class DailyForecastPoint(BaseModel):
    day_offset: Literal[1, 2, 3]
    date: date
    expected_units: float = Field(ge=0.0)


class SkuForecast(BaseModel):
    sku: str
    product_id: str
    daily_predictions: list[DailyForecastPoint] = Field(min_length=3, max_length=3)
    model_version: str


class LotRiskItem(BaseModel):
    lot_id: str
    sku: str
    units_at_risk: int = Field(ge=0)
    expected_sold_base: int = Field(ge=0)
    estimated_loss_cents: int = Field(ge=0)
    analysis_status: AnalysisStatus


class ForecastResponse(BaseModel):
    forecast_id: str
    business_id: str
    as_of: date
    timezone: str = "America/Lima"
    horizon_days: Literal[3] = 3
    model_version: str
    forecasts: list[SkuForecast]
    lot_risks: list[LotRiskItem]
