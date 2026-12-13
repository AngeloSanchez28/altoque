import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.main import create_app

TABLE_NAME = "altoque-main-test"
REGION = "us-east-1"


def _create_table() -> None:
    client = boto3.client("dynamodb", region_name=REGION)
    client.create_table(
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
def client():
    with mock_aws():
        _create_table()
        app = create_app()
        repo = DynamoDBRepository(table_name=TABLE_NAME, region_name=REGION)
        app.dependency_overrides[get_repository] = lambda: repo
        yield TestClient(app)
        app.dependency_overrides.clear()


def test_create_lot_persists_product_and_lot_in_pen_cents(client: TestClient) -> None:
    payload = {
        "sku": "traditional-baguette",
        "name": "Baguette Tradicional",
        "lot_id": "LOT-BAG-01",
        "quantity": 25,
        "expires_at": "2026-12-13",
        "unit_cost_cents": 250,
        "unit_price_cents": 450,
        "status": "fit",
    }

    res = client.post("/v1/lots?as_of=2026-12-12", json=payload)

    assert res.status_code == 201
    lot = res.json()
    assert lot["sku"] == "TRADITIONAL-BAGUETTE"
    assert lot["product_id"] == "PROD-TRADITIONAL-BAGUETTE"
    assert lot["unit_cost_cents"] == 250
    assert lot["unit_price_cents"] == 450
    assert lot["currency"] == "PEN"
    assert lot["analysis_status"] == "in_horizon"

    prod_res = client.get("/v1/products")
    assert prod_res.status_code == 200
    assert prod_res.json()["total"] == 1
    assert prod_res.json()["products"][0]["sku"] == "TRADITIONAL-BAGUETTE"


def test_create_duplicate_lot_returns_409_conflict(client: TestClient) -> None:
    payload = {
        "sku": "CROISSANT",
        "name": "Croissant Artesanal",
        "lot_id": "LOT-CRO-01",
        "quantity": 30,
        "expires_at": "2026-12-14",
        "unit_cost_cents": 320,
        "unit_price_cents": 600,
    }

    first = client.post("/v1/lots?as_of=2026-12-12", json=payload)
    second = client.post("/v1/lots?as_of=2026-12-12", json=payload)

    assert first.status_code == 201
    assert second.status_code == 409
    err = second.json()
    assert err["code"] == "LOT_ALREADY_EXISTS"
    assert err["request_id"]


def test_create_lot_rejects_invalid_values_with_422(client: TestClient) -> None:
    bad_payload = {
        "sku": "CROISSANT",
        "name": "Croissant Artesanal",
        "lot_id": "LOT-BAD-01",
        "quantity": -5,
        "expires_at": "2026-12-14",
        "unit_cost_cents": 320,
        "unit_price_cents": 0,
    }

    res = client.post("/v1/lots", json=bad_payload)

    assert res.status_code == 422
    err = res.json()
    assert err["code"] == "VALIDATION_ERROR"
    assert len(err["details"]) >= 2
    assert err["request_id"]


def test_list_lots_classifies_horizon_and_filters_by_sku_and_status(client: TestClient) -> None:
    lots = [
        {
            "sku": "TRADITIONAL-BAGUETTE",
            "name": "Baguette Tradicional",
            "lot_id": "LOT-BAG-01",
            "quantity": 25,
            "expires_at": "2026-12-13",
            "unit_cost_cents": 250,
            "unit_price_cents": 450,
            "status": "fit",
        },
        {
            "sku": "CROISSANT",
            "name": "Croissant Artesanal",
            "lot_id": "LOT-CRO-02",
            "quantity": 20,
            "expires_at": "2026-12-19",
            "unit_cost_cents": 320,
            "unit_price_cents": 600,
            "status": "fit",
        },
        {
            "sku": "BANETTE",
            "name": "Baguette Banette",
            "lot_id": "LOT-BAN-01",
            "quantity": 10,
            "expires_at": "2026-12-11",
            "unit_cost_cents": 260,
            "unit_price_cents": 480,
            "status": "fit",
        },
        {
            "sku": "COUPE",
            "name": "Pan Coupe",
            "lot_id": "LOT-COU-01",
            "quantity": 5,
            "expires_at": "2026-12-14",
            "unit_cost_cents": 200,
            "unit_price_cents": 380,
            "status": "unfit",
        },
    ]
    for item in lots:
        assert client.post("/v1/lots?as_of=2026-12-12", json=item).status_code == 201

    all_res = client.get("/v1/lots?as_of=2026-12-12")
    assert all_res.status_code == 200
    by_id = {lot["lot_id"]: lot for lot in all_res.json()["lots"]}
    assert by_id["LOT-BAG-01"]["analysis_status"] == "in_horizon"
    assert by_id["LOT-CRO-02"]["analysis_status"] == "outside_horizon"
    assert by_id["LOT-BAN-01"]["analysis_status"] == "expired"
    assert by_id["LOT-BAN-01"]["status"] == "expired"
    assert by_id["LOT-COU-01"]["analysis_status"] == "unfit"

    sku_res = client.get("/v1/lots?as_of=2026-12-12&sku=croissant")
    assert sku_res.json()["total"] == 1
    assert sku_res.json()["lots"][0]["lot_id"] == "LOT-CRO-02"

    exp_res = client.get("/v1/lots?as_of=2026-12-12&status=expired")
    assert exp_res.json()["total"] == 1
    assert exp_res.json()["lots"][0]["lot_id"] == "LOT-BAN-01"
