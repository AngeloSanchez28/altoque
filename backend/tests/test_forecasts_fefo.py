import io
import json
from datetime import date
from pathlib import Path
from typing import Any

import boto3
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.adapters.s3 import S3StorageAdapter, get_s3_adapter
from altoque_api.adapters.sagemaker import SageMakerForecastAdapter, get_sagemaker_adapter
from altoque_api.domain.fefo import simulate_sku_fefo
from altoque_api.main import create_app
from altoque_api.schemas.catalog import Lot

REPO_ROOT = Path(__file__).resolve().parents[2]
TABLE_NAME = "altoque-main-test"
BUCKET_NAME = "altoque-data-test"
REGION = "us-east-1"


class _FakeSageMakerRuntime:
    def __init__(self, demand_by_sku: dict[str, list[float]], *, fail: bool = False) -> None:
        self._demand_by_sku = demand_by_sku
        self._fail = fail
        self.last_payload: dict[str, Any] | None = None

    def invoke_endpoint(self, **kwargs: Any) -> dict[str, Any]:
        if self._fail:
            raise ClientError(
                {"Error": {"Code": "ModelError", "Message": "Endpoint unavailable"}},
                "InvokeEndpoint",
            )
        payload = json.loads(kwargs["Body"].decode("utf-8"))
        self.last_payload = payload
        as_of = date.fromisoformat(payload["as_of"])
        predictions = []
        for item in payload["items"]:
            sku = item["sku"]
            vals = self._demand_by_sku.get(sku, [10.0, 10.0, 10.0])
            predictions.append(
                {
                    "sku": sku,
                    "daily_predictions": [
                        {
                            "day_offset": idx + 1,
                            "date": date.fromordinal(as_of.toordinal() + idx + 1).isoformat(),
                            "expected_units": vals[idx],
                        }
                        for idx in range(3)
                    ],
                }
            )
        body = json.dumps(
            {
                "as_of": payload["as_of"],
                "horizon_days": 3,
                "model_version": "xgb-bakery-v1",
                "predictions": predictions,
            }
        ).encode("utf-8")
        return {"Body": io.BytesIO(body)}


def _make_lot(
    *,
    lot_id: str,
    sku: str = "TRADITIONAL-BAGUETTE",
    quantity: int,
    expires_at: date,
    status: str = "fit",
    unit_cost_cents: int = 250,
    unit_price_cents: int = 450,
) -> Lot:
    return Lot(
        lot_id=lot_id,
        product_id=f"PROD-{sku}",
        business_id="BIZ-DEMO-01",
        sku=sku,
        name="Baguette Tradicional",
        quantity=quantity,
        received_at=date(2026, 12, 12),
        expires_at=expires_at,
        unit_cost_cents=unit_cost_cents,
        unit_price_cents=unit_price_cents,
        status=status,  # type: ignore[arg-type]
        analysis_status="in_horizon",
        currency="PEN",
    )


def test_fefo_allocates_demand_without_double_counting_across_two_lots() -> None:
    as_of = date(2026, 12, 12)
    lot_1 = _make_lot(lot_id="LOT-BAG-01", quantity=25, expires_at=date(2026, 12, 13))
    lot_2 = _make_lot(lot_id="LOT-BAG-02", quantity=40, expires_at=date(2026, 12, 15))
    daily_demand = {
        date(2026, 12, 13): 15.0,
        date(2026, 12, 14): 20.0,
        date(2026, 12, 15): 15.0,
    }

    res = simulate_sku_fefo(lots=[lot_2, lot_1], daily_demand=daily_demand, as_of=as_of)

    # Day 1: 15 sold from LOT-BAG-01, 10 expire at end of D+1.
    assert res["LOT-BAG-01"].expected_sold == 15
    assert res["LOT-BAG-01"].units_at_risk == 10
    assert res["LOT-BAG-01"].estimated_loss_cents == 2500

    # Day 2 + Day 3: 35 sold from LOT-BAG-02, 5 at risk at end of D+3.
    assert res["LOT-BAG-02"].expected_sold == 35
    assert res["LOT-BAG-02"].units_at_risk == 5
    assert res["LOT-BAG-02"].estimated_loss_cents == 1250
    assert res["LOT-BAG-01"].expected_sold + res["LOT-BAG-02"].expected_sold == 50


def test_fefo_rolls_over_day1_demand_and_excludes_expired_unfit_out_of_horizon() -> None:
    as_of = date(2026, 12, 12)
    lot_exp = _make_lot(lot_id="LOT-EXP", quantity=50, expires_at=date(2026, 12, 11))
    lot_unfit = _make_lot(
        lot_id="LOT-UNFIT", quantity=50, expires_at=date(2026, 12, 13), status="unfit"
    )
    lot_1 = _make_lot(lot_id="LOT-1", quantity=10, expires_at=date(2026, 12, 13))
    lot_out = _make_lot(lot_id="LOT-OUT", quantity=30, expires_at=date(2026, 12, 19))
    daily_demand = {
        date(2026, 12, 13): 25.0,
        date(2026, 12, 14): 0.0,
        date(2026, 12, 15): 0.0,
    }

    res = simulate_sku_fefo(
        lots=[lot_exp, lot_unfit, lot_1, lot_out],
        daily_demand=daily_demand,
        as_of=as_of,
    )

    assert res["LOT-EXP"].expected_sold == 0
    assert res["LOT-EXP"].analysis_status == "expired"
    assert res["LOT-UNFIT"].expected_sold == 0
    assert res["LOT-UNFIT"].analysis_status == "unfit"
    assert res["LOT-1"].expected_sold == 10
    assert res["LOT-1"].units_at_risk == 0
    # Remaining 15 units of Day 1 demand roll over to fit out-of-horizon lot,
    # but out-of-horizon never reports units_at_risk.
    assert res["LOT-OUT"].expected_sold == 15
    assert res["LOT-OUT"].analysis_status == "outside_horizon"
    assert res["LOT-OUT"].units_at_risk == 0


def _setup_aws() -> None:
    ddb = boto3.client("dynamodb", region_name=REGION)
    ddb.create_table(
        TableName=TABLE_NAME,
        BillingMode="PAY_PER_REQUEST",
        AttributeDefinitions=[
            {"AttributeName": "PK", "AttributeType": "S"},
            {"AttributeName": "SK", "AttributeType": "S"},
        ],
        KeySchema=[
            {"AttributeName": "PK", "KeyType": "HASH"},
            {"AttributeName": "SK", "KeyType": "RANGE"},
        ],
    )
    boto3.client("s3", region_name=REGION).create_bucket(Bucket=BUCKET_NAME)


def test_post_forecasts_invokes_sagemaker_persists_forecast_and_attaches_lot_risk() -> None:
    with mock_aws():
        _setup_aws()
        app = create_app()
        repo = DynamoDBRepository(table_name=TABLE_NAME, region_name=REGION)
        s3 = S3StorageAdapter(bucket_name=BUCKET_NAME, region_name=REGION)
        fake_sm_client = _FakeSageMakerRuntime(
            demand_by_sku={
                "TRADITIONAL-BAGUETTE": [15.0, 20.0, 15.0],
                "CROISSANT": [10.0, 10.0, 10.0],
                "PAIN-AU-CHOCOLAT": [5.0, 5.0, 5.0],
                "COUPE": [4.0, 4.0, 4.0],
                "BANETTE": [5.0, 5.0, 5.0],
            }
        )
        sm_adapter = SageMakerForecastAdapter(
            endpoint_name="altoque-bakery-dev",
            region_name=REGION,
            runtime_client=fake_sm_client,
        )
        app.dependency_overrides[get_repository] = lambda: repo
        app.dependency_overrides[get_s3_adapter] = lambda: s3
        app.dependency_overrides[get_sagemaker_adapter] = lambda: sm_adapter
        client = TestClient(app)

        lots_csv = (REPO_ROOT / "fixtures" / "demo" / "products_lots.csv").read_text(
            encoding="utf-8"
        )
        sales_csv = (REPO_ROOT / "fixtures" / "demo" / "sales.csv").read_text(encoding="utf-8")
        assert (
            client.post(
                "/v1/imports?as_of=2026-12-12",
                json={"import_type": "products_lots", "csv_content": lots_csv},
            ).status_code
            == 201
        )
        assert (
            client.post(
                "/v1/imports",
                json={"import_type": "sales", "csv_content": sales_csv},
            ).status_code
            == 201
        )

        res = client.post("/v1/forecasts", json={"as_of": "2026-12-12", "horizon_days": 3})

        assert res.status_code == 201
        body = res.json()
        assert body["model_version"] == "xgb-bakery-v1"
        assert body["horizon_days"] == 3
        assert body["timezone"] == "America/Lima"

        risks = {r["lot_id"]: r for r in body["lot_risks"]}
        assert risks["LOT-BAG-01"]["units_at_risk"] == 10
        assert risks["LOT-BAG-02"]["units_at_risk"] == 5
        assert risks["LOT-CRO-02"]["analysis_status"] == "outside_horizon"
        assert risks["LOT-CRO-02"]["units_at_risk"] == 0
        assert risks["LOT-BAN-01"]["analysis_status"] == "expired"

        # Forecast is persisted and GET /v1/lots exposes attached risk summary
        saved = repo.get_forecast(business_id="BIZ-DEMO-01", forecast_id=body["forecast_id"])
        assert saved is not None
        assert saved.model_version == "xgb-bakery-v1"

        lots_res = client.get("/v1/lots?as_of=2026-12-12&sku=TRADITIONAL-BAGUETTE")
        bag01 = next(x for x in lots_res.json()["lots"] if x["lot_id"] == "LOT-BAG-01")
        assert bag01["risk"]["forecast_id"] == body["forecast_id"]
        assert bag01["risk"]["units_at_risk"] == 10


def test_post_forecasts_returns_503_when_sagemaker_fails_without_silent_mock() -> None:
    with mock_aws():
        _setup_aws()
        app = create_app()
        repo = DynamoDBRepository(table_name=TABLE_NAME, region_name=REGION)
        failing_sm = SageMakerForecastAdapter(
            endpoint_name="altoque-bakery-dev",
            region_name=REGION,
            runtime_client=_FakeSageMakerRuntime({}, fail=True),
        )
        app.dependency_overrides[get_repository] = lambda: repo
        app.dependency_overrides[get_sagemaker_adapter] = lambda: failing_sm
        client = TestClient(app)

        client.post(
            "/v1/lots?as_of=2026-12-12",
            json={
                "sku": "CROISSANT",
                "name": "Croissant Artesanal",
                "lot_id": "LOT-CRO-01",
                "quantity": 10,
                "expires_at": "2026-12-14",
                "unit_cost_cents": 320,
                "unit_price_cents": 600,
            },
        )

        res = client.post("/v1/forecasts", json={"as_of": "2026-12-12"})

        assert res.status_code == 503
        assert res.json()["code"] == "SAGEMAKER_UNAVAILABLE"
