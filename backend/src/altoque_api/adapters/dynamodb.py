from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from altoque_api.config import get_settings
from altoque_api.domain.horizon import classify_lot_analysis_status, get_lima_today
from altoque_api.schemas.catalog import (
    CreateLotRequest,
    Lot,
    LotRiskSummary,
    LotStatus,
    Product,
    normalize_business_id,
    normalize_sku,
)
from altoque_api.schemas.errors import APIError, ErrorDetail
from altoque_api.schemas.forecasts import (
    DailyForecastPoint,
    ForecastResponse,
    LotRiskItem,
    SkuForecast,
)
from altoque_api.schemas.imports import ImportType, SaleRecord
from altoque_api.schemas.scenarios import (
    InterventionResponse,
    ScenarioAssumptions,
    ScenarioResponse,
)


def _to_int(value: Any) -> int:
    if isinstance(value, Decimal):
        return int(value)
    return int(value)


class DynamoDBRepository:
    """Single-table DynamoDB repository for AlToque entities."""

    def __init__(self, *, table_name: str, region_name: str) -> None:
        self._table_name = table_name
        self._region_name = region_name
        self._dynamodb = boto3.resource("dynamodb", region_name=region_name)
        self._table = self._dynamodb.Table(table_name)

    @staticmethod
    def _pk(business_id: str) -> str:
        return f"BUSINESS#{business_id}"

    @staticmethod
    def _product_sk(sku: str) -> str:
        return f"PRODUCT#{sku}"

    @staticmethod
    def _lot_sk(lot_id: str) -> str:
        return f"LOT#{lot_id}"

    @staticmethod
    def _sale_sk(sku: str, sale_date: date) -> str:
        return f"SALE#{sku}#{sale_date.isoformat()}"

    @staticmethod
    def _import_sk(file_hash: str) -> str:
        return f"IMPORT#{file_hash}"

    @staticmethod
    def _forecast_sk(forecast_id: str) -> str:
        return f"FORECAST#{forecast_id}"

    @staticmethod
    def _scenario_sk(scenario_id: str) -> str:
        return f"SCENARIO#{scenario_id}"

    @staticmethod
    def _intervention_sk(intervention_id: str) -> str:
        return f"INTERVENTION#{intervention_id}"

    def upsert_product(
        self,
        *,
        business_id: str,
        sku: str,
        name: str,
        unit: str = "unit",
        unit_weight_g: int | None = None,
    ) -> Product:
        biz = normalize_business_id(business_id)
        norm_sku = normalize_sku(sku)
        product_id = f"PROD-{norm_sku}"
        item: dict[str, Any] = {
            "PK": self._pk(biz),
            "SK": self._product_sk(norm_sku),
            "entity_type": "PRODUCT",
            "product_id": product_id,
            "business_id": biz,
            "sku": norm_sku,
            "name": name.strip(),
            "unit": unit,
        }
        if unit_weight_g is not None:
            item["unit_weight_g"] = unit_weight_g

        try:
            self._table.put_item(Item=item)
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo guardar el producto en DynamoDB.",
            ) from exc

        return Product(
            product_id=product_id,
            business_id=biz,
            sku=norm_sku,
            name=item["name"],
            unit=unit,
            unit_weight_g=unit_weight_g,
        )

    def list_products(self, *, business_id: str, sku: str | None = None) -> list[Product]:
        biz = normalize_business_id(business_id)
        sk_prefix = self._product_sk(normalize_sku(sku)) if sku else "PRODUCT#"
        try:
            key_expr = Key("PK").eq(self._pk(biz)) & Key("SK").begins_with(sk_prefix)
            response = self._table.query(KeyConditionExpression=key_expr)
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo consultar productos en DynamoDB.",
            ) from exc

        products: list[Product] = []
        for item in response.get("Items", []):
            if sku and item.get("sku") != normalize_sku(sku):
                continue
            products.append(
                Product(
                    product_id=item["product_id"],
                    business_id=item["business_id"],
                    sku=item["sku"],
                    name=item["name"],
                    unit=item.get("unit", "unit"),
                    unit_weight_g=_to_int(item["unit_weight_g"])
                    if "unit_weight_g" in item
                    else None,
                )
            )
        products.sort(key=lambda p: p.sku)
        return products

    def create_lot(self, payload: CreateLotRequest, *, as_of: date | None = None) -> Lot:
        reference_date = as_of or get_lima_today()
        product = self.upsert_product(
            business_id=payload.business_id,
            sku=payload.sku,
            name=payload.name,
        )
        received_at = payload.received_at or reference_date
        item: dict[str, Any] = {
            "PK": self._pk(payload.business_id),
            "SK": self._lot_sk(payload.lot_id),
            "entity_type": "LOT",
            "lot_id": payload.lot_id,
            "product_id": product.product_id,
            "business_id": payload.business_id,
            "sku": payload.sku,
            "name": payload.name,
            "quantity": payload.quantity,
            "received_at": received_at.isoformat(),
            "expires_at": payload.expires_at.isoformat(),
            "unit_cost_cents": payload.unit_cost_cents,
            "unit_price_cents": payload.unit_price_cents,
            "status": payload.status,
            "currency": "PEN",
        }

        try:
            self._table.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)",
            )
        except ClientError as exc:
            error_code = exc.response.get("Error", {}).get("Code")
            if error_code == "ConditionalCheckFailedException":
                raise APIError(
                    status_code=409,
                    code="LOT_ALREADY_EXISTS",
                    message=f"El lote '{payload.lot_id}' ya existe para el negocio.",
                    details=[
                        ErrorDetail(field="lot_id", message="Identificador de lote duplicado")
                    ],
                ) from exc
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo registrar el lote en DynamoDB.",
            ) from exc

        return self._item_to_lot(item, as_of=reference_date)

    def get_lot(self, *, business_id: str, lot_id: str, as_of: date | None = None) -> Lot | None:
        biz = normalize_business_id(business_id)
        try:
            response = self._table.get_item(Key={"PK": self._pk(biz), "SK": self._lot_sk(lot_id)})
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo consultar el lote en DynamoDB.",
            ) from exc

        item = response.get("Item")
        if not item:
            return None
        return self._item_to_lot(item, as_of=as_of or get_lima_today())

    def list_lots(
        self,
        *,
        business_id: str,
        status: LotStatus | None = None,
        sku: str | None = None,
        as_of: date | None = None,
    ) -> list[Lot]:
        biz = normalize_business_id(business_id)
        norm_sku = normalize_sku(sku) if sku else None
        reference_date = as_of or get_lima_today()
        try:
            response = self._table.query(
                KeyConditionExpression=Key("PK").eq(self._pk(biz)) & Key("SK").begins_with("LOT#")
            )
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo listar lotes en DynamoDB.",
            ) from exc

        lots: list[Lot] = []
        for item in response.get("Items", []):
            lot = self._item_to_lot(item, as_of=reference_date)
            if norm_sku and lot.sku != norm_sku:
                continue
            if status and lot.status != status:
                continue
            lots.append(lot)

        lots.sort(key=lambda lot: (lot.expires_at, lot.received_at or date.min, lot.lot_id))
        return lots

    def has_import_hash(self, *, business_id: str, file_hash: str) -> bool:
        biz = normalize_business_id(business_id)
        try:
            res = self._table.get_item(
                Key={"PK": self._pk(biz), "SK": self._import_sk(file_hash)}
            )
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo verificar duplicados de importacion en DynamoDB.",
            ) from exc
        return "Item" in res

    def record_import(
        self,
        *,
        business_id: str,
        import_id: str,
        import_type: ImportType,
        file_hash: str,
        s3_key: str | None,
        is_simulated: bool,
        accepted: int,
        rejected: int,
        duplicates_skipped: int,
    ) -> None:
        biz = normalize_business_id(business_id)
        item: dict[str, Any] = {
            "PK": self._pk(biz),
            "SK": self._import_sk(file_hash),
            "entity_type": "IMPORT",
            "import_id": import_id,
            "import_type": import_type,
            "file_hash": file_hash,
            "s3_key": s3_key or "",
            "is_simulated": is_simulated,
            "accepted": accepted,
            "rejected": rejected,
            "duplicates_skipped": duplicates_skipped,
            "created_at": datetime.now(UTC).isoformat(),
        }
        try:
            self._table.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)",
            )
        except ClientError as exc:
            error_code = exc.response.get("Error", {}).get("Code")
            if error_code == "ConditionalCheckFailedException":
                raise APIError(
                    status_code=409,
                    code="DUPLICATE_IMPORT",
                    message="Este archivo CSV ya fue importado previamente.",
                    details=[
                        ErrorDetail(field="file_hash", message=f"Hash duplicado: {file_hash}")
                    ],
                ) from exc
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo registrar la auditoria de importacion en DynamoDB.",
            ) from exc

    def put_sale_if_absent(self, sale: SaleRecord) -> bool:
        """Persist a daily SKU sale record; returns False if already present."""
        biz = normalize_business_id(sale.business_id)
        norm_sku = normalize_sku(sale.sku)
        item: dict[str, Any] = {
            "PK": self._pk(biz),
            "SK": self._sale_sk(norm_sku, sale.date),
            "entity_type": "SALE",
            "business_id": biz,
            "sku": norm_sku,
            "date": sale.date.isoformat(),
            "quantity": sale.quantity,
            "unit_price_cents": sale.unit_price_cents,
            "discount_pct": sale.discount_pct,
        }
        try:
            self._table.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)",
            )
            return True
        except ClientError as exc:
            error_code = exc.response.get("Error", {}).get("Code")
            if error_code == "ConditionalCheckFailedException":
                return False
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo guardar el registro de venta en DynamoDB.",
            ) from exc

    def list_sales(self, *, business_id: str, sku: str | None = None) -> list[SaleRecord]:
        biz = normalize_business_id(business_id)
        sk_prefix = f"SALE#{normalize_sku(sku)}#" if sku else "SALE#"
        try:
            key_expr = Key("PK").eq(self._pk(biz)) & Key("SK").begins_with(sk_prefix)
            response = self._table.query(KeyConditionExpression=key_expr)
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo consultar ventas en DynamoDB.",
            ) from exc

        sales = [
            SaleRecord(
                business_id=item["business_id"],
                sku=item["sku"],
                date=date.fromisoformat(item["date"]),
                quantity=_to_int(item["quantity"]),
                unit_price_cents=_to_int(item["unit_price_cents"]),
                discount_pct=_to_int(item.get("discount_pct", 0)),
            )
            for item in response.get("Items", [])
        ]
        sales.sort(key=lambda s: (s.sku, s.date))
        return sales

    @staticmethod
    def _item_to_lot(item: dict[str, Any], *, as_of: date) -> Lot:
        expires_at = date.fromisoformat(item["expires_at"])
        received_at = date.fromisoformat(item["received_at"]) if item.get("received_at") else None
        raw_status: LotStatus = item.get("status", "fit")
        analysis_status = classify_lot_analysis_status(
            status=raw_status,
            expires_at=expires_at,
            as_of=as_of,
        )
        effective_status: LotStatus = "expired" if analysis_status == "expired" else raw_status
        raw_risk = item.get("risk")
        risk_summary: LotRiskSummary | None = None
        if isinstance(raw_risk, dict):
            risk_summary = LotRiskSummary(
                forecast_id=raw_risk["forecast_id"],
                units_at_risk=_to_int(raw_risk["units_at_risk"]),
                expected_sold_base=_to_int(raw_risk["expected_sold_base"]),
                estimated_loss_cents=_to_int(raw_risk["estimated_loss_cents"]),
                analysis_status=raw_risk["analysis_status"],
            )
        return Lot(
            lot_id=item["lot_id"],
            product_id=item["product_id"],
            business_id=item["business_id"],
            sku=item["sku"],
            name=item["name"],
            quantity=_to_int(item["quantity"]),
            received_at=received_at,
            expires_at=expires_at,
            unit_cost_cents=_to_int(item["unit_cost_cents"]),
            unit_price_cents=_to_int(item["unit_price_cents"]),
            status=effective_status,
            analysis_status=analysis_status,
            currency="PEN",
            risk=risk_summary,
        )

    def save_forecast(self, forecast: ForecastResponse) -> None:
        biz = normalize_business_id(forecast.business_id)
        item: dict[str, Any] = {
            "PK": self._pk(biz),
            "SK": self._forecast_sk(forecast.forecast_id),
            "entity_type": "FORECAST",
            "forecast_id": forecast.forecast_id,
            "business_id": biz,
            "as_of": forecast.as_of.isoformat(),
            "timezone": forecast.timezone,
            "horizon_days": forecast.horizon_days,
            "model_version": forecast.model_version,
            "forecasts": [
                {
                    "sku": sf.sku,
                    "product_id": sf.product_id,
                    "model_version": sf.model_version,
                    "daily_predictions": [
                        {
                            "day_offset": p.day_offset,
                            "date": p.date.isoformat(),
                            "expected_units": Decimal(str(p.expected_units)),
                        }
                        for p in sf.daily_predictions
                    ],
                }
                for sf in forecast.forecasts
            ],
            "lot_risks": [
                {
                    "lot_id": lr.lot_id,
                    "sku": lr.sku,
                    "units_at_risk": lr.units_at_risk,
                    "expected_sold_base": lr.expected_sold_base,
                    "estimated_loss_cents": lr.estimated_loss_cents,
                    "analysis_status": lr.analysis_status,
                }
                for lr in forecast.lot_risks
            ],
            "created_at": datetime.now(UTC).isoformat(),
        }
        try:
            self._table.put_item(Item=item)
            for lr in forecast.lot_risks:
                self._table.update_item(
                    Key={"PK": self._pk(biz), "SK": self._lot_sk(lr.lot_id)},
                    UpdateExpression="SET #risk = :risk",
                    ExpressionAttributeNames={"#risk": "risk"},
                    ExpressionAttributeValues={
                        ":risk": {
                            "forecast_id": forecast.forecast_id,
                            "units_at_risk": lr.units_at_risk,
                            "expected_sold_base": lr.expected_sold_base,
                            "estimated_loss_cents": lr.estimated_loss_cents,
                            "analysis_status": lr.analysis_status,
                        }
                    },
                )
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo guardar el pronostico en DynamoDB.",
            ) from exc

    def get_forecast(self, *, business_id: str, forecast_id: str) -> ForecastResponse | None:
        biz = normalize_business_id(business_id)
        try:
            res = self._table.get_item(
                Key={"PK": self._pk(biz), "SK": self._forecast_sk(forecast_id)}
            )
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo consultar el pronostico en DynamoDB.",
            ) from exc
        item = res.get("Item")
        if not item:
            return None

        sku_forecasts = [
            SkuForecast(
                sku=sf["sku"],
                product_id=sf["product_id"],
                model_version=sf["model_version"],
                daily_predictions=[
                    DailyForecastPoint(
                        day_offset=_to_int(p["day_offset"]),
                        date=date.fromisoformat(p["date"]),
                        expected_units=float(p["expected_units"]),
                    )
                    for p in sf["daily_predictions"]
                ],
            )
            for sf in item.get("forecasts", [])
        ]
        lot_risks = [
            LotRiskItem(
                lot_id=lr["lot_id"],
                sku=lr["sku"],
                units_at_risk=_to_int(lr["units_at_risk"]),
                expected_sold_base=_to_int(lr["expected_sold_base"]),
                estimated_loss_cents=_to_int(lr["estimated_loss_cents"]),
                analysis_status=lr["analysis_status"],
            )
            for lr in item.get("lot_risks", [])
        ]
        return ForecastResponse(
            forecast_id=item["forecast_id"],
            business_id=item["business_id"],
            as_of=date.fromisoformat(item["as_of"]),
            timezone=item.get("timezone", "America/Lima"),
            horizon_days=3,
            model_version=item["model_version"],
            forecasts=sku_forecasts,
            lot_risks=lot_risks,
        )

    def save_scenario(self, *, business_id: str, scenario: ScenarioResponse) -> None:
        biz = normalize_business_id(business_id)
        item: dict[str, Any] = {
            "PK": self._pk(biz),
            "SK": self._scenario_sk(scenario.scenario_id),
            "entity_type": "SCENARIO",
            "business_id": biz,
            "scenario_id": scenario.scenario_id,
            "lot_id": scenario.lot_id,
            "forecast_id": scenario.forecast_id,
            "sku": scenario.sku,
            "discount_pct": scenario.discount_pct,
            "channel": scenario.channel,
            "demand_sensitivity": Decimal(str(scenario.demand_sensitivity)),
            "scenario_type": scenario.scenario_type,
            "feasible": scenario.feasible,
            "infeasibility_reason": scenario.infeasibility_reason or "",
            "expected_sold": scenario.expected_sold,
            "remaining": scenario.remaining,
            "promotional_price_cents": scenario.promotional_price_cents,
            "revenue_cents": scenario.revenue_cents,
            "baseline_revenue_cents": scenario.baseline_revenue_cents,
            "total_cost_cents": scenario.total_cost_cents,
            "intervention_cost_cents": scenario.intervention_cost_cents,
            "lot_result_cents": scenario.lot_result_cents,
            "baseline_result_cents": scenario.baseline_result_cents,
            "incremental_value_cents": scenario.incremental_value_cents,
            "currency": scenario.currency,
            "assumptions": {
                "formula": scenario.assumptions.formula,
                "promo_window_end": scenario.assumptions.promo_window_end.isoformat(),
                "sku_wide_fefo": scenario.assumptions.sku_wide_fefo,
                "is_hypothetical_sensitivity": scenario.assumptions.is_hypothetical_sensitivity,
            },
            "created_at": datetime.now(UTC).isoformat(),
        }
        try:
            self._table.put_item(Item=item)
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo guardar el escenario en DynamoDB.",
            ) from exc

    def get_scenario(self, *, business_id: str, scenario_id: str) -> ScenarioResponse | None:
        biz = normalize_business_id(business_id)
        try:
            res = self._table.get_item(
                Key={"PK": self._pk(biz), "SK": self._scenario_sk(scenario_id)}
            )
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo consultar el escenario en DynamoDB.",
            ) from exc
        item = res.get("Item")
        if not item:
            return None
        raw_assump = item["assumptions"]
        return ScenarioResponse(
            scenario_id=item["scenario_id"],
            lot_id=item["lot_id"],
            forecast_id=item["forecast_id"],
            sku=item["sku"],
            discount_pct=_to_int(item["discount_pct"]),  # type: ignore[arg-type]
            channel=item.get("channel", "store"),
            demand_sensitivity=float(item["demand_sensitivity"]),  # type: ignore[arg-type]
            scenario_type="hypothetical",
            feasible=bool(item["feasible"]),
            infeasibility_reason=item.get("infeasibility_reason") or None,
            expected_sold=_to_int(item["expected_sold"]),
            remaining=_to_int(item["remaining"]),
            promotional_price_cents=_to_int(item["promotional_price_cents"]),
            revenue_cents=_to_int(item["revenue_cents"]),
            baseline_revenue_cents=_to_int(item["baseline_revenue_cents"]),
            total_cost_cents=_to_int(item["total_cost_cents"]),
            intervention_cost_cents=_to_int(item["intervention_cost_cents"]),
            lot_result_cents=_to_int(item["lot_result_cents"]),
            baseline_result_cents=_to_int(item["baseline_result_cents"]),
            incremental_value_cents=_to_int(item["incremental_value_cents"]),
            currency="PEN",
            assumptions=ScenarioAssumptions(
                formula=raw_assump["formula"],
                promo_window_end=date.fromisoformat(raw_assump["promo_window_end"]),
                sku_wide_fefo=bool(raw_assump.get("sku_wide_fefo", True)),
                is_hypothetical_sensitivity=bool(
                    raw_assump.get("is_hypothetical_sensitivity", True)
                ),
            ),
        )

    def save_intervention(
        self, *, business_id: str, intervention: InterventionResponse
    ) -> None:
        biz = normalize_business_id(business_id)
        item: dict[str, Any] = {
            "PK": self._pk(biz),
            "SK": self._intervention_sk(intervention.intervention_id),
            "entity_type": "INTERVENTION",
            "business_id": biz,
            "intervention_id": intervention.intervention_id,
            "scenario_id": intervention.scenario_id,
            "lot_id": intervention.lot_id,
            "status": intervention.status,
            "approved_at": intervention.approved_at.isoformat(),
            "model_version": intervention.model_version or "",
            "scenario_type": intervention.scenario_type,
            "approved_copy": intervention.approved_copy or "",
            "notes": intervention.notes or "",
        }
        try:
            self._table.put_item(Item=item)
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="DYNAMODB_UNAVAILABLE",
                message="No se pudo registrar la intervencion en DynamoDB.",
            ) from exc


def get_repository() -> DynamoDBRepository:
    settings = get_settings()
    return DynamoDBRepository(
        table_name=settings.dynamodb_table_name,
        region_name=settings.aws_region,
    )
