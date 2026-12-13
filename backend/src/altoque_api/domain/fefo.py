from dataclasses import dataclass
from datetime import date, timedelta

from altoque_api.domain.horizon import HORIZON_DAYS, classify_lot_analysis_status
from altoque_api.schemas.catalog import AnalysisStatus, Lot
from altoque_api.schemas.forecasts import DailyForecastPoint, LotRiskItem


@dataclass(frozen=True)
class FefoLotAllocation:
    lot_id: str
    sku: str
    analysis_status: AnalysisStatus
    expected_sold: int
    remaining_after_window: int
    units_at_risk: int
    estimated_loss_cents: int


def simulate_sku_fefo(
    *,
    lots: list[Lot],
    daily_demand: dict[date, float],
    as_of: date,
) -> dict[str, FefoLotAllocation]:
    """Allocate daily demand across fit lots of a single SKU in strict FEFO order.

    Rules:
    - Expired, unfit, or withdrawn lots consume zero demand and are excluded from FEFO.
    - Fit lots are ordered by (expires_at ASC, received_at ASC, lot_id ASC).
    - Each day's demand in D+1..D+3 is allocated sequentially to fit lots with
      expires_at >= day and remaining stock > 0, preventing double counting.
    - Out-of-horizon lots (expires_at > as_of + 3) can absorb leftover demand during
      D+1..D+3, but report units_at_risk = 0 because demand is never extrapolated past D+3.
    """
    classified: dict[str, AnalysisStatus] = {}
    fit_lots: list[Lot] = []

    for lot in lots:
        status = classify_lot_analysis_status(
            status=lot.status,
            expires_at=lot.expires_at,
            as_of=as_of,
        )
        classified[lot.lot_id] = status
        if status in ("in_horizon", "outside_horizon"):
            fit_lots.append(lot)

    fit_lots.sort(key=lambda lot: (lot.expires_at, lot.received_at or date.min, lot.lot_id))

    remaining_float: dict[str, float] = {lot.lot_id: float(lot.quantity) for lot in fit_lots}
    sold_float: dict[str, float] = {lot.lot_id: 0.0 for lot in fit_lots}

    horizon_dates = [as_of + timedelta(days=offset) for offset in range(1, HORIZON_DAYS + 1)]
    for day in horizon_dates:
        demand_left = max(0.0, float(daily_demand.get(day, 0.0)))
        if demand_left <= 0.0:
            continue
        for lot in fit_lots:
            if demand_left <= 0.0:
                break
            if lot.expires_at < day:
                continue
            avail = remaining_float[lot.lot_id]
            if avail <= 0.0:
                continue
            allocated = min(avail, demand_left)
            remaining_float[lot.lot_id] = avail - allocated
            sold_float[lot.lot_id] += allocated
            demand_left -= allocated

    results: dict[str, FefoLotAllocation] = {}
    for lot in lots:
        status = classified[lot.lot_id]
        if status in ("expired", "unfit"):
            results[lot.lot_id] = FefoLotAllocation(
                lot_id=lot.lot_id,
                sku=lot.sku,
                analysis_status=status,
                expected_sold=0,
                remaining_after_window=lot.quantity,
                units_at_risk=0,
                estimated_loss_cents=0,
            )
            continue

        expected_sold = min(lot.quantity, max(0, int(round(sold_float[lot.lot_id]))))
        remaining = lot.quantity - expected_sold
        if status == "in_horizon":
            units_at_risk = remaining
            estimated_loss_cents = units_at_risk * lot.unit_cost_cents
        else:
            units_at_risk = 0
            estimated_loss_cents = 0

        results[lot.lot_id] = FefoLotAllocation(
            lot_id=lot.lot_id,
            sku=lot.sku,
            analysis_status=status,
            expected_sold=expected_sold,
            remaining_after_window=remaining,
            units_at_risk=units_at_risk,
            estimated_loss_cents=estimated_loss_cents,
        )

    return results


def compute_lot_risks_from_forecasts(
    *,
    lots: list[Lot],
    daily_points_by_sku: dict[str, list[DailyForecastPoint]],
    as_of: date,
) -> list[LotRiskItem]:
    lots_by_sku: dict[str, list[Lot]] = {}
    for lot in lots:
        lots_by_sku.setdefault(lot.sku, []).append(lot)

    risk_items: list[LotRiskItem] = []
    for sku, sku_lots in sorted(lots_by_sku.items()):
        points = daily_points_by_sku.get(sku, [])
        demand_map = {p.date: p.expected_units for p in points}
        allocations = simulate_sku_fefo(lots=sku_lots, daily_demand=demand_map, as_of=as_of)
        for lot in sorted(
            sku_lots, key=lambda item: (item.expires_at, item.received_at or date.min, item.lot_id)
        ):
            alloc = allocations[lot.lot_id]
            risk_items.append(
                LotRiskItem(
                    lot_id=alloc.lot_id,
                    sku=alloc.sku,
                    units_at_risk=alloc.units_at_risk,
                    expected_sold_base=alloc.expected_sold,
                    estimated_loss_cents=alloc.estimated_loss_cents,
                    analysis_status=alloc.analysis_status,
                )
            )
    return risk_items
