import io
import json
from datetime import date
from typing import Any

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.adapters.sagemaker import SageMakerForecastAdapter, get_sagemaker_adapter
from altoque_api.main import create_app

TABLE_NAME = "altoque-main-test"
REGION = "us-east-1"


class _StubSageMaker:
    def __init__(self, demand_by_sku: dict[str, list[float]]) -> None:
        self._demand = demand_by_sku

    def invoke_endpoint(self, **kwargs: Any) -> dict[str, Any]:
        payload = json.loads(kwargs["Body"].decode("utf-8"))
        as_of = date.fromisoformat(payload["as_of"])
        preds = []
        for item in payload["items"]:
            sku = item["sku"]
            vals = self._demand[sku]
            preds.append(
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
                "predictions": preds,
            }
        ).encode("utf-8")
        return {"Body": io.BytesIO(body)}


def _create_table() -> None:
    boto3.client("dynamodb", region_name=REGION).create_table(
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


@pytest.fixture
def env():
    with mock_aws():
        _create_table()
        app = create_app()
        repo = DynamoDBRepository(table_name=TABLE_NAME, region_name=REGION)
        sm = SageMakerForecastAdapter(
            endpoint_name="altoque-bakery-dev",
            region_name=REGION,
            runtime_client=_StubSageMaker(
                {
                    "TRADITIONAL-BAGUETTE": [10.0, 10.0, 10.0],
                    "CROISSANT": [30.0, 30.0, 30.0],
                    "PAIN-AU-CHOCOLAT": [10.0, 10.0, 10.0],
                    "BANETTE": [5.0, 5.0, 5.0],
                }
            ),
        )
        app.dependency_overrides[get_repository] = lambda: repo
        app.dependency_overrides[get_sagemaker_adapter] = lambda: sm
        client = TestClient(app)

        # Seed lots covering:
        # 1) LOT-BAG-01: benefits from discount (qty 25, base D+1 demand 10, cost 250, price 450)
        # 2) LOT-CRO-01: already sells out at 0% -> must recommend keep_price
        # 3) LOT-PAC-01: tight margin (cost 450, price 500) -> 20% & 30% below cost (infeasible)
        # 4) LOT-CRO-OUT: outside_horizon (2026-12-19) -> blocked with 409
        # 5) LOT-BAN-EXP: expired (2026-12-11) -> blocked with 409
        seed_lots = [
            {
                "sku": "TRADITIONAL-BAGUETTE",
                "name": "Baguette Tradicional",
                "lot_id": "LOT-BAG-01",
                "quantity": 25,
                "expires_at": "2026-12-13",
                "unit_cost_cents": 250,
                "unit_price_cents": 450,
            },
            {
                "sku": "CROISSANT",
                "name": "Croissant Artesanal",
                "lot_id": "LOT-CRO-01",
                "quantity": 10,
                "expires_at": "2026-12-13",
                "unit_cost_cents": 320,
                "unit_price_cents": 600,
            },
            {
                "sku": "CROISSANT",
                "name": "Croissant Artesanal",
                "lot_id": "LOT-CRO-OUT",
                "quantity": 20,
                "expires_at": "2026-12-19",
                "unit_cost_cents": 320,
                "unit_price_cents": 600,
            },
            {
                "sku": "PAIN-AU-CHOCOLAT",
                "name": "Pain au Chocolat",
                "lot_id": "LOT-PAC-01",
                "quantity": 25,
                "expires_at": "2026-12-13",
                "unit_cost_cents": 450,
                "unit_price_cents": 500,
            },
            {
                "sku": "BANETTE",
                "name": "Baguette Banette",
                "lot_id": "LOT-BAN-EXP",
                "quantity": 10,
                "expires_at": "2026-12-11",
                "unit_cost_cents": 260,
                "unit_price_cents": 480,
            },
        ]
        for lot in seed_lots:
            assert client.post("/v1/lots?as_of=2026-12-12", json=lot).status_code == 201

        fc_res = client.post("/v1/forecasts", json={"as_of": "2026-12-12", "horizon_days": 3})
        assert fc_res.status_code == 201
        forecast_id = fc_res.json()["forecast_id"]
        yield client, forecast_id
        app.dependency_overrides.clear()


def test_scenario_zero_discount_reproduces_baseline_and_discount_improves_value(env) -> None:
    client, forecast_id = env

    base_res = client.post(
        "/v1/scenarios",
        json={
            "lot_id": "LOT-BAG-01",
            "forecast_id": forecast_id,
            "discount_pct": 0,
            "channel": "store",
            "demand_sensitivity": 1.5,
        },
    )
    assert base_res.status_code == 201
    base = base_res.json()
    assert base["scenario_type"] == "hypothetical"
    assert base["feasible"] is True
    assert base["expected_sold"] == 10
    assert base["remaining"] == 15
    assert base["incremental_value_cents"] == 0

    disc_res = client.post(
        "/v1/scenarios",
        json={
            "lot_id": "LOT-BAG-01",
            "forecast_id": forecast_id,
            "discount_pct": 20,
            "channel": "store",
            "demand_sensitivity": 1.5,
        },
    )
    assert disc_res.status_code == 201
    disc = disc_res.json()
    # 10 * (1 + 1.5 * 0.20) = 13 units sold at 360 cents = 4680 vs 4500 base (+180 cents)
    assert disc["feasible"] is True
    assert disc["expected_sold"] == 13
    assert disc["promotional_price_cents"] == 360
    assert disc["revenue_cents"] == 4680
    assert disc["baseline_revenue_cents"] == 4500
    assert disc["incremental_value_cents"] == 180


def test_recommendations_marks_below_cost_infeasible_and_keeps_price_when_nothing_beats_base(
    env,
) -> None:
    client, forecast_id = env

    # Tight margin lot: cost 450, price 500 -> 10% = 450 (feasible), 20% = 400 (infeasible)
    tight_res = client.post(
        "/v1/recommendations",
        json={
            "lot_id": "LOT-PAC-01",
            "forecast_id": forecast_id,
            "demand_sensitivity": 1.5,
        },
    )
    assert tight_res.status_code == 200
    by_disc = {s["discount_pct"]: s for s in tight_res.json()["scenarios"]}
    assert by_disc[10]["feasible"] is True
    assert by_disc[20]["feasible"] is False
    assert by_disc[30]["feasible"] is False
    assert by_disc[20]["infeasibility_reason"] is not None

    # Already selling out at 0% -> must recommend keep_price
    keep_res = client.post(
        "/v1/recommendations",
        json={
            "lot_id": "LOT-CRO-01",
            "forecast_id": forecast_id,
            "demand_sensitivity": 1.5,
        },
    )
    assert keep_res.status_code == 200
    assert keep_res.json()["recommended_action"] == "keep_price"


def test_blocks_expired_and_outside_horizon_lots_and_logs_approved_intervention(env) -> None:
    client, forecast_id = env

    out_res = client.post(
        "/v1/recommendations",
        json={"lot_id": "LOT-CRO-OUT", "forecast_id": forecast_id},
    )
    assert out_res.status_code == 409
    assert out_res.json()["code"] == "LOT_OUTSIDE_HORIZON"

    exp_res = client.post(
        "/v1/recommendations",
        json={"lot_id": "LOT-BAN-EXP", "forecast_id": forecast_id},
    )
    assert exp_res.status_code == 409
    assert exp_res.json()["code"] == "LOT_EXPIRED"

    rec_res = client.post(
        "/v1/recommendations",
        json={
            "lot_id": "LOT-BAG-01",
            "forecast_id": forecast_id,
            "demand_sensitivity": 1.5,
        },
    )
    assert rec_res.status_code == 200
    rec = rec_res.json()
    assert rec["recommended_action"] == "discount"

    int_res = client.post(
        "/v1/interventions",
        json={
            "scenario_id": rec["recommended_scenario_id"],
            "notes": "Aprobado por encargado para turno tarde",
        },
    )
    assert int_res.status_code == 201
    body = int_res.json()
    assert body["status"] == "approved"
    assert body["model_version"] == "xgb-bakery-v1"
    assert body["scenario_type"] == "hypothetical"
