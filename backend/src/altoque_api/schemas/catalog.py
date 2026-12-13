from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Currency = Literal["PEN"]
LotStatus = Literal["fit", "unfit", "expired", "withdrawn"]
AnalysisStatus = Literal["in_horizon", "outside_horizon", "expired", "unfit"]


def normalize_sku(value: str) -> str:
    cleaned = value.strip().upper()
    if not cleaned:
        raise ValueError("sku no puede estar vacio")
    return cleaned


def normalize_business_id(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("business_id no puede estar vacio")
    return cleaned


class Product(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: str
    business_id: str
    sku: str
    name: str
    unit: str = "unit"
    unit_weight_g: int | None = Field(default=None, ge=1)


class ProductListResponse(BaseModel):
    products: list[Product]
    total: int = Field(ge=0)


class LotRiskSummary(BaseModel):
    forecast_id: str
    units_at_risk: int = Field(ge=0)
    expected_sold_base: int = Field(ge=0)
    estimated_loss_cents: int = Field(ge=0)
    analysis_status: AnalysisStatus


class CreateLotRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_id: str = Field(default="BIZ-DEMO-01", min_length=1, max_length=64)
    sku: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=120)
    lot_id: str = Field(..., min_length=1, max_length=64)
    quantity: int = Field(..., ge=0)
    received_at: date | None = None
    expires_at: date
    unit_cost_cents: int = Field(..., ge=0)
    unit_price_cents: int = Field(..., ge=1)
    status: LotStatus = "fit"

    @field_validator("business_id")
    @classmethod
    def _validate_business_id(cls, value: str) -> str:
        return normalize_business_id(value)

    @field_validator("sku")
    @classmethod
    def _validate_sku(cls, value: str) -> str:
        return normalize_sku(value)

    @field_validator("name", "lot_id")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("El campo no puede estar vacio")
        return cleaned


class Lot(BaseModel):
    lot_id: str
    product_id: str
    business_id: str
    sku: str
    name: str
    quantity: int = Field(ge=0)
    received_at: date | None = None
    expires_at: date
    unit_cost_cents: int = Field(ge=0)
    unit_price_cents: int = Field(ge=1)
    status: LotStatus
    analysis_status: AnalysisStatus
    currency: Currency = "PEN"
    risk: LotRiskSummary | None = None


class LotListResponse(BaseModel):
    lots: list[Lot]
    total: int = Field(ge=0)
