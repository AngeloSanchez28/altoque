from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from altoque_api.schemas.catalog import Currency, normalize_business_id

DiscountPct = Literal[0, 10, 20, 30]
DemandSensitivity = Literal[0.5, 1.0, 1.5]
Channel = Literal["store"]
RecommendedAction = Literal["discount", "keep_price"]


class ScenarioAssumptions(BaseModel):
    formula: str
    promo_window_end: date
    sku_wide_fefo: bool = True
    is_hypothetical_sensitivity: bool = True


class ScenarioRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_id: str = Field(default="BIZ-DEMO-01", min_length=1, max_length=64)
    lot_id: str = Field(..., min_length=1, max_length=64)
    forecast_id: str = Field(..., min_length=1, max_length=64)
    discount_pct: DiscountPct
    channel: Channel = "store"
    demand_sensitivity: DemandSensitivity
    intervention_cost_cents: int = Field(default=0, ge=0)

    @field_validator("business_id")
    @classmethod
    def _validate_business_id(cls, value: str) -> str:
        return normalize_business_id(value)


class ScenarioResponse(BaseModel):
    scenario_id: str
    lot_id: str
    forecast_id: str
    sku: str
    discount_pct: DiscountPct
    channel: Channel = "store"
    demand_sensitivity: DemandSensitivity
    scenario_type: Literal["hypothetical"] = "hypothetical"
    feasible: bool
    infeasibility_reason: str | None = None
    expected_sold: int = Field(ge=0)
    remaining: int = Field(ge=0)
    promotional_price_cents: int = Field(ge=0)
    revenue_cents: int = Field(ge=0)
    baseline_revenue_cents: int = Field(ge=0)
    total_cost_cents: int = Field(ge=0)
    intervention_cost_cents: int = Field(ge=0)
    lot_result_cents: int
    baseline_result_cents: int
    incremental_value_cents: int
    currency: Currency = "PEN"
    assumptions: ScenarioAssumptions


class RecommendationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_id: str = Field(default="BIZ-DEMO-01", min_length=1, max_length=64)
    lot_id: str = Field(..., min_length=1, max_length=64)
    forecast_id: str = Field(..., min_length=1, max_length=64)
    demand_sensitivity: DemandSensitivity = 1.0
    intervention_cost_cents: int = Field(default=0, ge=0)

    @field_validator("business_id")
    @classmethod
    def _validate_business_id(cls, value: str) -> str:
        return normalize_business_id(value)


class RecommendationResponse(BaseModel):
    lot_id: str
    forecast_id: str
    recommended_action: RecommendedAction
    recommended_scenario_id: str
    scenario_type: Literal["hypothetical"] = "hypothetical"
    currency: Currency = "PEN"
    scenarios: list[ScenarioResponse]


class InterventionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_id: str = Field(default="BIZ-DEMO-01", min_length=1, max_length=64)
    scenario_id: str = Field(..., min_length=1, max_length=64)
    approved_copy: str | None = None
    notes: str | None = None

    @field_validator("business_id")
    @classmethod
    def _validate_business_id(cls, value: str) -> str:
        return normalize_business_id(value)


class InterventionResponse(BaseModel):
    intervention_id: str
    scenario_id: str
    lot_id: str
    status: Literal["approved"] = "approved"
    approved_at: datetime
    model_version: str | None = None
    scenario_type: Literal["hypothetical"] = "hypothetical"
    approved_copy: str | None = None
    notes: str | None = None
