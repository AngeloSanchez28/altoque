from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from altoque_api.schemas.catalog import Currency, normalize_business_id
from altoque_api.schemas.scenarios import DiscountPct

CopilotTone = Literal["directo", "cercano", "urgente"]


class CopilotRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_id: str = Field(default="BIZ-DEMO-01", min_length=1, max_length=64)
    scenario_id: str = Field(..., min_length=1, max_length=64)
    tone: CopilotTone = "cercano"

    @field_validator("business_id")
    @classmethod
    def _validate_business_id(cls, value: str) -> str:
        return normalize_business_id(value)


class GroundedFigures(BaseModel):
    discount_pct: DiscountPct
    expected_sold: int = Field(ge=0)
    remaining: int = Field(ge=0)
    promotional_price_cents: int = Field(ge=0)
    incremental_value_cents: int
    currency: Currency = "PEN"


class CopilotResponse(BaseModel):
    scenario_id: str
    explanation: str
    rescue_plan: list[str]
    whatsapp_copy: str
    model_id: str
    used_fallback: bool
    grounded_figures: GroundedFigures
