import io
import json
import re
from datetime import date
from pathlib import Path
from typing import Any

import boto3
from fastapi.testclient import TestClient
from moto import mock_aws

from altoque_api.adapters.bedrock import BedrockCopilotAdapter, get_bedrock_adapter
from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.adapters.s3 import S3StorageAdapter, get_s3_adapter
from altoque_api.adapters.sagemaker import SageMakerForecastAdapter, get_sagemaker_adapter
from altoque_api.main import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_ROOT = Path(__file__).resolve().parents[1]
TABLE_NAME = "altoque-e2e-test"
BUCKET_NAME = "altoque-e2e-bucket"
REGION = "us-east-1"


class _E2ESageMakerRuntime:
    def invoke_endpoint(self, **kwargs: Any) -> dict[str, Any]:
        payload = json.loads(kwargs["Body"].decode("utf-8"))
        as_of = date.fromisoformat(payload["as_of"])
        demand_map = {
            "TRADITIONAL-BAGUETTE": [10.0, 12.0, 10.0],
            "CROISSANT": [8.0, 8.0, 8.0],
            "PAIN-AU-CHOCOLAT": [6.0, 6.0, 6.0],
            "COUPE": [5.0, 5.0, 5.0],
            "BANETTE": [4.0, 4.0, 4.0],
        }
        predictions = []
        for item in payload["items"]:
            sku = item["sku"]
            vals = demand_map.get(sku, [5.0, 5.0, 5.0])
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
                "model_version": "xgb-bakery-e2e-v1",
                "predictions": predictions,
            }
        ).encode("utf-8")
        return {"Body": io.BytesIO(body)}


class _E2EBedrockRuntime:
    def converse(self, **kwargs: Any) -> dict[str, Any]:
        content = json.dumps(
            {
                "explanation": (
                    "Bajo sensibilidad hipotetica, aplicar el descuento recomendado incrementa "
                    "el valor recuperado frente a mantener el precio actual."
                ),
                "rescue_plan": [
                    "Etiquetar el lote con el precio promocional calculado.",
                    "Exhibir en primera linea respetando orden FEFO.",
                    "Compartir el mensaje promocional por WhatsApp en el turno.",
                ],
                "whatsapp_copy": (
                    "Promocion en tienda hasta agotar stock del lote: Baguette Tradicional "
                    "con descuento especial hoy."
                ),
            },
            ensure_ascii=False,
        )
        return {"output": {"message": {"content": [{"text": content}]}}}


def _setup_aws_resources() -> None:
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
    boto3.client("s3", region_name=REGION).create_bucket(Bucket=BUCKET_NAME)


def test_full_frontend_to_backend_e2e_mvp_flow() -> None:
    """Reproduce the exact API sequence consumed by apps/web/src/lib/api.ts."""
    with mock_aws():
        _setup_aws_resources()
        app = create_app()
        repo = DynamoDBRepository(table_name=TABLE_NAME, region_name=REGION)
        s3 = S3StorageAdapter(bucket_name=BUCKET_NAME, region_name=REGION)
        sm = SageMakerForecastAdapter(
            endpoint_name="altoque-bakery-e2e",
            region_name=REGION,
            runtime_client=_E2ESageMakerRuntime(),
        )
        bedrock = BedrockCopilotAdapter(
            model_id="amazon.nova-micro-v1:0",
            region_name=REGION,
            allow_labeled_fallback=False,
            runtime_client=_E2EBedrockRuntime(),
        )
        app.dependency_overrides[get_repository] = lambda: repo
        app.dependency_overrides[get_s3_adapter] = lambda: s3
        app.dependency_overrides[get_sagemaker_adapter] = lambda: sm
        app.dependency_overrides[get_bedrock_adapter] = lambda: bedrock
        client = TestClient(app)

        # 1. Health check
        health = client.get("/v1/health")
        assert health.status_code == 200
        assert health.json()["currency"] == "PEN"
        assert health.json()["timezone"] == "America/Lima"

        # 2. Import demo CSVs (products_lots + sales)
        lots_csv = (REPO_ROOT / "fixtures" / "demo" / "products_lots.csv").read_text(
            encoding="utf-8"
        )
        sales_csv = (REPO_ROOT / "fixtures" / "demo" / "sales.csv").read_text(encoding="utf-8")

        imp_lots = client.post(
            "/v1/imports?as_of=2026-12-12",
            json={
                "business_id": "BIZ-DEMO-01",
                "import_type": "products_lots",
                "csv_content": lots_csv,
                "filename": "products_lots.csv",
                "is_simulated": True,
            },
        )
        assert imp_lots.status_code == 201
        assert imp_lots.json()["accepted"] == 7

        imp_sales = client.post(
            "/v1/imports",
            json={
                "business_id": "BIZ-DEMO-01",
                "import_type": "sales",
                "csv_content": sales_csv,
                "filename": "sales.csv",
                "is_simulated": True,
            },
        )
        assert imp_sales.status_code == 201
        assert imp_sales.json()["accepted"] == 35

        # Duplicate import guard
        dup_imp = client.post(
            "/v1/imports?as_of=2026-12-12",
            json={
                "business_id": "BIZ-DEMO-01",
                "import_type": "products_lots",
                "csv_content": lots_csv,
            },
        )
        assert dup_imp.status_code == 409

        # 3. Products & Lots listing
        products = client.get("/v1/products?business_id=BIZ-DEMO-01")
        assert products.status_code == 200
        assert products.json()["total"] == 5

        lots = client.get("/v1/lots?business_id=BIZ-DEMO-01&as_of=2026-12-12")
        assert lots.status_code == 200
        assert lots.json()["total"] == 7

        # 4. Forecast via SageMaker + FEFO
        fc_res = client.post(
            "/v1/forecasts",
            json={"business_id": "BIZ-DEMO-01", "as_of": "2026-12-12", "horizon_days": 3},
        )
        assert fc_res.status_code == 201
        fc = fc_res.json()
        forecast_id = fc["forecast_id"]
        assert fc["model_version"] == "xgb-bakery-e2e-v1"

        # 5. Guardrails on outside_horizon and expired lots
        out_res = client.post(
            "/v1/recommendations",
            json={"lot_id": "LOT-CRO-02", "forecast_id": forecast_id},
        )
        assert out_res.status_code == 409
        assert out_res.json()["code"] == "LOT_OUTSIDE_HORIZON"

        exp_res = client.post(
            "/v1/recommendations",
            json={"lot_id": "LOT-BAN-01", "forecast_id": forecast_id},
        )
        assert exp_res.status_code == 409
        assert exp_res.json()["code"] == "LOT_EXPIRED"

        # 6. Recommendations + single scenario simulation on in-horizon lot
        rec_res = client.post(
            "/v1/recommendations",
            json={
                "business_id": "BIZ-DEMO-01",
                "lot_id": "LOT-BAG-01",
                "forecast_id": forecast_id,
                "demand_sensitivity": 1.5,
                "intervention_cost_cents": 0,
            },
        )
        assert rec_res.status_code == 200
        rec = rec_res.json()
        assert rec["recommended_action"] == "discount"
        assert rec["scenario_type"] == "hypothetical"
        assert len(rec["scenarios"]) == 4

        scn_res = client.post(
            "/v1/scenarios",
            json={
                "business_id": "BIZ-DEMO-01",
                "lot_id": "LOT-BAG-01",
                "forecast_id": forecast_id,
                "discount_pct": 20,
                "channel": "store",
                "demand_sensitivity": 1.5,
                "intervention_cost_cents": 0,
            },
        )
        assert scn_res.status_code == 201
        assert scn_res.json()["incremental_value_cents"] == 180

        # 7. Bedrock Copilot explanation + immutable grounded figures
        cop_res = client.post(
            "/v1/copilot",
            json={
                "business_id": "BIZ-DEMO-01",
                "scenario_id": rec["recommended_scenario_id"],
                "tone": "cercano",
            },
        )
        assert cop_res.status_code == 200
        cop = cop_res.json()
        assert cop["used_fallback"] is False
        assert cop["grounded_figures"]["currency"] == "PEN"

        # 8. Log approved intervention
        int_res = client.post(
            "/v1/interventions",
            json={
                "business_id": "BIZ-DEMO-01",
                "scenario_id": rec["recommended_scenario_id"],
                "approved_copy": cop["whatsapp_copy"],
                "notes": "QA E2E aprobado",
            },
        )
        assert int_res.status_code == 201
        assert int_res.json()["status"] == "approved"
        assert int_res.json()["model_version"] == "xgb-bakery-e2e-v1"


def test_cors_allows_configured_origins_and_blocks_untrusted_origin() -> None:
    app = create_app()
    client = TestClient(app)

    for allowed_origin in ("http://localhost:3000", "http://localhost:5173"):
        res = client.options(
            "/v1/lots",
            headers={
                "Origin": allowed_origin,
                "Access-Control-Request-Method": "GET",
            },
        )
        assert res.status_code == 200
        assert res.headers.get("access-control-allow-origin") == allowed_origin
        assert res.headers.get("access-control-allow-credentials") != "true"

    blocked = client.options(
        "/v1/lots",
        headers={
            "Origin": "https://untrusted.example.com",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert blocked.headers.get("access-control-allow-origin") is None


def test_security_scan_no_hardcoded_aws_keys_or_env_secrets_in_backend() -> None:
    secret_pattern = re.compile(r"(AKIA[0-9A-Z]{16}|aws_secret_access_key\s*=\s*\S+)")
    assert not (BACKEND_ROOT / ".env").exists()

    for directory in (BACKEND_ROOT / "src", BACKEND_ROOT / "infra"):
        for file_path in directory.rglob("*"):
            if not file_path.is_file() or "__pycache__" in file_path.parts:
                continue
            text = file_path.read_text(encoding="utf-8", errors="ignore")
            assert not secret_pattern.search(text), f"Posible secreto detectado en {file_path}"
