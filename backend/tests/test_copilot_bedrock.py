import io
import json
from datetime import date
from typing import Any

import boto3
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from altoque_api.adapters.bedrock import BedrockCopilotAdapter, get_bedrock_adapter
from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.adapters.sagemaker import SageMakerForecastAdapter, get_sagemaker_adapter
from altoque_api.main import create_app

TABLE_NAME = "altoque-main-test"
REGION = "us-east-1"


class _StubSageMaker:
    def invoke_endpoint(self, **kwargs: Any) -> dict[str, Any]:
        payload = json.loads(kwargs["Body"].decode("utf-8"))
        as_of = date.fromisoformat(payload["as_of"])
        preds = [
            {
                "sku": item["sku"],
                "daily_predictions": [
                    {
                        "day_offset": idx + 1,
                        "date": date.fromordinal(as_of.toordinal() + idx + 1).isoformat(),
                        "expected_units": 10.0,
                    }
                    for idx in range(3)
                ],
            }
            for item in payload["items"]
        ]
        body = json.dumps(
            {
                "as_of": payload["as_of"],
                "horizon_days": 3,
                "model_version": "xgb-bakery-v1",
                "predictions": preds,
            }
        ).encode("utf-8")
        return {"Body": io.BytesIO(body)}


class _StubBedrockRuntime:
    def __init__(self, *, fail: bool = False) -> None:
        self._fail = fail
        self.last_request: dict[str, Any] | None = None

    def converse(self, **kwargs: Any) -> dict[str, Any]:
        self.last_request = kwargs
        if self._fail:
            raise ClientError(
                {"Error": {"Code": "ThrottlingException", "Message": "Rate exceeded"}},
                "Converse",
            )
        content = json.dumps(
            {
                "explanation": (
                    "Con un descuento hipotetico del 20% a S/ 3.60, se estima vender 13 unidades "
                    "y recuperar S/ 1.80 adicionales frente al escenario base."
                ),
                "rescue_plan": [
                    "Aplicar etiqueta promocional de S/ 3.60 al lote LOT-BAG-01.",
                    "Exhibir en zona de caja respetando orden FEFO.",
                    "Enviar el mensaje promocional a clientes frecuentes por WhatsApp.",
                ],
                "whatsapp_copy": (
                    "Hoy en el minimarket: Baguette Tradicional con 20% de descuento a S/ 3.60 "
                    "(antes S/ 4.50). Disponible hasta el 2026-12-13."
                ),
            },
            ensure_ascii=False,
        )
        return {"output": {"message": {"content": [{"text": content}]}}}


def _seed_scenario(*, allow_fallback: bool, fail_bedrock: bool):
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
    app = create_app()
    repo = DynamoDBRepository(table_name=TABLE_NAME, region_name=REGION)
    sm = SageMakerForecastAdapter(
        endpoint_name="altoque-bakery-dev",
        region_name=REGION,
        runtime_client=_StubSageMaker(),
    )
    fake_bedrock = _StubBedrockRuntime(fail=fail_bedrock)
    bedrock = BedrockCopilotAdapter(
        model_id="amazon.nova-micro-v1:0",
        region_name=REGION,
        allow_labeled_fallback=allow_fallback,
        runtime_client=fake_bedrock,
    )
    app.dependency_overrides[get_repository] = lambda: repo
    app.dependency_overrides[get_sagemaker_adapter] = lambda: sm
    app.dependency_overrides[get_bedrock_adapter] = lambda: bedrock
    client = TestClient(app)

    client.post(
        "/v1/lots?as_of=2026-12-12",
        json={
            "sku": "TRADITIONAL-BAGUETTE",
            "name": "Baguette Tradicional",
            "lot_id": "LOT-BAG-01",
            "quantity": 25,
            "expires_at": "2026-12-13",
            "unit_cost_cents": 250,
            "unit_price_cents": 450,
        },
    )
    client.post(
        "/v1/lots?as_of=2026-12-12",
        json={
            "sku": "PAIN-AU-CHOCOLAT",
            "name": "Pain au Chocolat",
            "lot_id": "LOT-PAC-01",
            "quantity": 25,
            "expires_at": "2026-12-13",
            "unit_cost_cents": 450,
            "unit_price_cents": 500,
        },
    )
    fc_id = client.post("/v1/forecasts", json={"as_of": "2026-12-12"}).json()["forecast_id"]
    scn = client.post(
        "/v1/scenarios",
        json={
            "lot_id": "LOT-BAG-01",
            "forecast_id": fc_id,
            "discount_pct": 20,
            "channel": "store",
            "demand_sensitivity": 1.5,
        },
    ).json()
    infeasible_scn = client.post(
        "/v1/scenarios",
        json={
            "lot_id": "LOT-PAC-01",
            "forecast_id": fc_id,
            "discount_pct": 30,
            "channel": "store",
            "demand_sensitivity": 1.5,
        },
    ).json()
    return client, fake_bedrock, scn, infeasible_scn


def test_copilot_returns_bedrock_plan_with_immutable_grounded_figures() -> None:
    with mock_aws():
        client, fake_bedrock, scn, _ = _seed_scenario(allow_fallback=False, fail_bedrock=False)

        res = client.post(
            "/v1/copilot",
            json={"scenario_id": scn["scenario_id"], "tone": "cercano"},
        )

        assert res.status_code == 200
        body = res.json()
        assert body["used_fallback"] is False
        assert body["model_id"] == "amazon.nova-micro-v1:0"
        assert len(body["rescue_plan"]) == 3
        assert "S/ 3.60" in body["whatsapp_copy"]
        assert body["grounded_figures"] == {
            "discount_pct": 20,
            "expected_sold": 13,
            "remaining": 12,
            "promotional_price_cents": 360,
            "incremental_value_cents": 180,
            "currency": "PEN",
        }
        assert fake_bedrock.last_request is not None
        assert fake_bedrock.last_request["modelId"] == "amazon.nova-micro-v1:0"


def test_copilot_returns_503_on_bedrock_failure_by_default() -> None:
    with mock_aws():
        client, _, scn, _ = _seed_scenario(allow_fallback=False, fail_bedrock=True)

        res = client.post(
            "/v1/copilot",
            json={"scenario_id": scn["scenario_id"], "tone": "directo"},
        )

        assert res.status_code == 503
        assert res.json()["code"] == "BEDROCK_UNAVAILABLE"


def test_copilot_returns_labeled_fallback_when_explicitly_enabled() -> None:
    with mock_aws():
        client, _, scn, _ = _seed_scenario(allow_fallback=True, fail_bedrock=True)

        res = client.post(
            "/v1/copilot",
            json={"scenario_id": scn["scenario_id"], "tone": "urgente"},
        )

        assert res.status_code == 200
        body = res.json()
        assert body["used_fallback"] is True
        assert body["model_id"] == "deterministic-fallback"
        assert "[Fallback determinista]" in body["explanation"]
        assert "S/ 3.60" in body["whatsapp_copy"]
        assert body["grounded_figures"]["promotional_price_cents"] == 360


def test_copilot_rejects_missing_or_infeasible_scenario() -> None:
    with mock_aws():
        client, _, _, infeasible_scn = _seed_scenario(allow_fallback=False, fail_bedrock=False)

        missing_res = client.post("/v1/copilot", json={"scenario_id": "scn-nonexistent"})
        assert missing_res.status_code == 404
        assert missing_res.json()["code"] == "SCENARIO_NOT_FOUND"

        inf_res = client.post("/v1/copilot", json={"scenario_id": infeasible_scn["scenario_id"]})
        assert inf_res.status_code == 409
        assert inf_res.json()["code"] == "SCENARIO_INFEASIBLE"
