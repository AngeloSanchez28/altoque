import csv
import json
from pathlib import Path

import yaml
from fastapi.testclient import TestClient

from altoque_api.main import app

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_health_endpoint_returns_expected_contract() -> None:
    client = TestClient(app)
    response = client.get("/v1/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "altoque-api"
    assert body["timezone"] == "America/Lima"
    assert body["currency"] == "PEN"
    assert "timestamp" in body


def test_openapi_contract_has_all_required_v1_paths() -> None:
    contract_path = REPO_ROOT / "contracts" / "openapi.yaml"
    spec = yaml.safe_load(contract_path.read_text(encoding="utf-8"))

    assert spec["openapi"] == "3.1.0"
    expected_paths = {
        "/v1/health",
        "/v1/imports",
        "/v1/products",
        "/v1/lots",
        "/v1/forecasts",
        "/v1/scenarios",
        "/v1/recommendations",
        "/v1/copilot",
        "/v1/interventions",
    }
    assert expected_paths.issubset(set(spec["paths"].keys()))


def test_inference_contract_is_valid_json_with_horizon_3() -> None:
    contract_path = REPO_ROOT / "contracts" / "inference_contract.json"
    data = json.loads(contract_path.read_text(encoding="utf-8"))

    assert data["request_example"]["horizon_days"] == 3
    assert data["response_example"]["horizon_days"] == 3
    assert len(data["response_example"]["predictions"][0]["daily_predictions"]) == 3


def test_demo_fixtures_match_minimum_csv_headers_and_fefo_coverage() -> None:
    lots_path = REPO_ROOT / "fixtures" / "demo" / "products_lots.csv"
    sales_path = REPO_ROOT / "fixtures" / "demo" / "sales.csv"

    with lots_path.open(encoding="utf-8", newline="") as f:
        lots_reader = csv.DictReader(f)
        assert lots_reader.fieldnames == [
            "sku",
            "name",
            "lot_id",
            "quantity",
            "unit_cost",
            "unit_price",
            "expires_at",
        ]
        lots_rows = list(lots_reader)

    skus = [row["sku"] for row in lots_rows]
    assert len(set(skus)) <= 5
    # At least one SKU must have >= 2 lots to validate FEFO without double counting
    assert any(skus.count(sku) >= 2 for sku in set(skus))

    with sales_path.open(encoding="utf-8", newline="") as f:
        sales_reader = csv.DictReader(f)
        assert sales_reader.fieldnames == [
            "sku",
            "date",
            "quantity",
            "unit_price",
            "discount_pct",
        ]
        sales_rows = list(sales_reader)

    assert len(sales_rows) >= 7
