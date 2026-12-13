from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from altoque_api.schemas.catalog import normalize_business_id
from altoque_api.schemas.errors import ErrorDetail

ImportType = Literal["products_lots", "sales"]


class ImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_id: str = Field(default="BIZ-DEMO-01", min_length=1, max_length=64)
    import_type: ImportType
    csv_content: str | None = None
    s3_key: str | None = None
    filename: str | None = None
    is_simulated: bool = False

    @model_validator(mode="after")
    def _validate_source(self) -> "ImportRequest":
        self.business_id = normalize_business_id(self.business_id)
        has_csv = bool(self.csv_content and self.csv_content.strip())
        has_s3 = bool(self.s3_key and self.s3_key.strip())
        if not has_csv and not has_s3:
            raise ValueError("Debe enviar 'csv_content' o 's3_key'.")
        if has_csv and has_s3:
            raise ValueError("Envie solo uno entre 'csv_content' o 's3_key', no ambos.")
        if self.s3_key:
            self.s3_key = self.s3_key.strip()
        return self


class ImportResponse(BaseModel):
    import_id: str
    import_type: ImportType
    file_hash: str
    s3_key: str | None = None
    accepted: int = Field(ge=0)
    rejected: int = Field(ge=0)
    duplicates_skipped: int = Field(ge=0)
    errors: list[ErrorDetail] = []


class SaleRecord(BaseModel):
    business_id: str
    sku: str
    date: date
    quantity: int = Field(ge=0)
    unit_price_cents: int = Field(ge=1)
    discount_pct: int = Field(default=0, ge=0, le=100)
