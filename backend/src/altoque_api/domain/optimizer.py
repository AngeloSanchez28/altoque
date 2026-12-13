from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from uuid import uuid4

from altoque_api.domain.fefo import simulate_sku_fefo
from altoque_api.domain.horizon import classify_lot_analysis_status
from altoque_api.schemas.catalog import Lot
from altoque_api.schemas.errors import APIError, ErrorDetail
from altoque_api.schemas.forecasts import ForecastResponse, SkuForecast
from altoque_api.schemas.scenarios import (
    Channel,
    DemandSensitivity,
    DiscountPct,
    RecommendationResponse,
    ScenarioAssumptions,
    ScenarioResponse,
)

EVALUATED_DISCOUNTS: tuple[DiscountPct, ...] = (0, 10, 20, 30)
HYPOTHETICAL_FORMULA = "demanda_escenario = demanda_base * (1 + sensibilidad * descuento_decimal)"


def compute_promotional_price_cents(unit_price_cents: int, discount_pct: DiscountPct) -> int:
    multiplier = Decimal(100 - discount_pct) / Decimal(100)
    raw = Decimal(unit_price_cents) * multiplier
    return int(raw.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def validate_lot_eligible_for_rescue(*, lot: Lot, as_of: date) -> None:
    analysis_status = classify_lot_analysis_status(
        status=lot.status,
        expires_at=lot.expires_at,
        as_of=as_of,
    )
    if analysis_status == "expired":
        raise APIError(
            status_code=409,
            code="LOT_EXPIRED",
            message=f"El lote '{lot.lot_id}' esta vencido y no puede promocionarse.",
            details=[ErrorDetail(field="lot_id", message="Lote vencido respecto a as_of")],
        )
    if analysis_status == "unfit":
        raise APIError(
            status_code=409,
            code="LOT_UNFIT",
            message=f"El lote '{lot.lot_id}' no es apto para venta y esta bloqueado.",
            details=[ErrorDetail(field="lot_id", message="Lote marcado como unfit/withdrawn")],
        )
    if analysis_status == "outside_horizon":
        raise APIError(
            status_code=409,
            code="LOT_OUTSIDE_HORIZON",
            message=f"El lote '{lot.lot_id}' vence fuera del horizonte D+1..D+3.",
            details=[
                ErrorDetail(
                    field="lot_id",
                    message="Solo se recomiendan descuentos para lotes dentro de D+1..D+3",
                )
            ],
        )


def _extract_sku_forecast(forecast: ForecastResponse, sku: str) -> SkuForecast:
    for sf in forecast.forecasts:
        if sf.sku == sku:
            return sf
    raise APIError(
        status_code=404,
        code="SKU_FORECAST_NOT_FOUND",
        message=f"El pronostico '{forecast.forecast_id}' no contiene datos para el SKU '{sku}'.",
        details=[ErrorDetail(field="forecast_id", message=f"SKU '{sku}' ausente en forecast")],
    )


def evaluate_discount_scenario(
    *,
    target_lot: Lot,
    sku_lots: list[Lot],
    forecast: ForecastResponse,
    discount_pct: DiscountPct,
    demand_sensitivity: DemandSensitivity,
    channel: Channel = "store",
    intervention_cost_cents: int = 0,
) -> ScenarioResponse:
    validate_lot_eligible_for_rescue(lot=target_lot, as_of=forecast.as_of)
    sku_forecast = _extract_sku_forecast(forecast, target_lot.sku)
    base_daily = {p.date: p.expected_units for p in sku_forecast.daily_predictions}

    # Baseline (0% discount, 0 intervention cost) with full SKU-wide FEFO
    base_allocs = simulate_sku_fefo(lots=sku_lots, daily_demand=base_daily, as_of=forecast.as_of)
    base_lot_alloc = base_allocs[target_lot.lot_id]

    total_cost_cents = target_lot.quantity * target_lot.unit_cost_cents
    baseline_revenue_cents = base_lot_alloc.expected_sold * target_lot.unit_price_cents
    baseline_result_cents = baseline_revenue_cents - total_cost_cents

    promo_price_cents = compute_promotional_price_cents(target_lot.unit_price_cents, discount_pct)
    effective_intervention_cost = 0 if discount_pct == 0 else intervention_cost_cents

    feasible = True
    infeasibility_reason: str | None = None
    if discount_pct > 0 and promo_price_cents < target_lot.unit_cost_cents:
        feasible = False
        infeasibility_reason = (
            f"El precio promocional ({promo_price_cents} centimos) queda por debajo del "
            f"costo unitario ({target_lot.unit_cost_cents} centimos)."
        )

    # Apply SKU-wide hypothetical demand lift only up to target_lot.expires_at
    discount_decimal = discount_pct / 100.0
    lift_factor = 1.0 + (demand_sensitivity * discount_decimal)
    scenario_daily: dict[date, float] = {}
    for day, base_units in base_daily.items():
        if discount_pct > 0 and day <= target_lot.expires_at:
            scenario_daily[day] = base_units * lift_factor
        else:
            scenario_daily[day] = base_units

    scen_allocs = simulate_sku_fefo(
        lots=sku_lots, daily_demand=scenario_daily, as_of=forecast.as_of
    )
    scen_lot_alloc = scen_allocs[target_lot.lot_id]

    revenue_cents = scen_lot_alloc.expected_sold * promo_price_cents
    lot_result_cents = revenue_cents - total_cost_cents - effective_intervention_cost
    incremental_value_cents = lot_result_cents - baseline_result_cents

    return ScenarioResponse(
        scenario_id=f"scn-{uuid4().hex[:12]}",
        lot_id=target_lot.lot_id,
        forecast_id=forecast.forecast_id,
        sku=target_lot.sku,
        discount_pct=discount_pct,
        channel=channel,
        demand_sensitivity=demand_sensitivity,
        scenario_type="hypothetical",
        feasible=feasible,
        infeasibility_reason=infeasibility_reason,
        expected_sold=scen_lot_alloc.expected_sold,
        remaining=target_lot.quantity - scen_lot_alloc.expected_sold,
        promotional_price_cents=promo_price_cents,
        revenue_cents=revenue_cents,
        baseline_revenue_cents=baseline_revenue_cents,
        total_cost_cents=total_cost_cents,
        intervention_cost_cents=effective_intervention_cost,
        lot_result_cents=lot_result_cents,
        baseline_result_cents=baseline_result_cents,
        incremental_value_cents=incremental_value_cents,
        currency="PEN",
        assumptions=ScenarioAssumptions(
            formula=HYPOTHETICAL_FORMULA,
            promo_window_end=target_lot.expires_at,
            sku_wide_fefo=True,
            is_hypothetical_sensitivity=True,
        ),
    )


def recommend_best_scenario(
    *,
    target_lot: Lot,
    sku_lots: list[Lot],
    forecast: ForecastResponse,
    demand_sensitivity: DemandSensitivity = 1.0,
    intervention_cost_cents: int = 0,
) -> RecommendationResponse:
    scenarios = [
        evaluate_discount_scenario(
            target_lot=target_lot,
            sku_lots=sku_lots,
            forecast=forecast,
            discount_pct=disc,
            demand_sensitivity=demand_sensitivity,
            intervention_cost_cents=intervention_cost_cents,
        )
        for disc in EVALUATED_DISCOUNTS
    ]

    scenarios.sort(key=lambda s: (not s.feasible, -s.incremental_value_cents, s.discount_pct))

    baseline = next(s for s in scenarios if s.discount_pct == 0)
    best_feasible = next((s for s in scenarios if s.feasible), baseline)

    if best_feasible.discount_pct > 0 and best_feasible.incremental_value_cents > 0:
        recommended_action = "discount"
        recommended_scenario_id = best_feasible.scenario_id
    else:
        recommended_action = "keep_price"
        recommended_scenario_id = baseline.scenario_id

    return RecommendationResponse(
        lot_id=target_lot.lot_id,
        forecast_id=forecast.forecast_id,
        recommended_action=recommended_action,
        recommended_scenario_id=recommended_scenario_id,
        scenario_type="hypothetical",
        currency="PEN",
        scenarios=scenarios,
    )
