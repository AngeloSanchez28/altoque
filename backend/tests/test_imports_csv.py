from pathlib import Path

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from altoque_api.adapters.dynamodb import DynamoDBRepository, get_repository
from altoque_api.adapters.s3 import S3StorageAdapter, get_s3_adapter
from altoque_api.main import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
TABLE_NAME = "altoque-main-test"
BUCKET_NAME = "altoque-data-test"
REGION = "us-east-1"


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
    s3 = boto3.client("s3", region_name=REGION)
    s3.create_bucket(Bucket=BUCKET_NAME)


@pytest.fixture
def client():
    with mock_aws():
        _setup_aws()
        app = create_app()
        repo = DynamoDBRepository(table_name=TABLE_NAME, region_name=REGION)
        s3_adapter = S3StorageAdapter(bucket_name=BUCKET_NAME, region_name=REGION)
        app.dependency_overrides[get_repository] = lambda: repo
        app.dependency_overrides[get_s3_adapter] = lambda: s3_adapter
        yield TestClient(app), repo, s3_adapter
        app.dependency_overrides.clear()


def test_import_demo_products_lots_csv_persists_to_s3_and_dynamodb(client) -> None:
    http, _, _ = client
    csv_text = (REPO_ROOT / "fixtures" / "demo" / "products_lots.csv").read_text(encoding="utf-8")

    res = http.post(
        "/v1/imports?as_of=2026-12-12",
        json={
            "import_type": "products_lots",
            "csv_content": csv_text,
            "filename": "products_lots.csv",
            "is_simulated": True,
        },
    )

    assert res.status_code == 201
    body = res.json()
    assert body["accepted"] == 7
    assert body["rejected"] == 0
    assert body["duplicates_skipped"] == 0
    assert body["s3_key"].startswith("raw/BIZ-DEMO-01/")

    # Re-importing the exact same CSV is rejected with 409 DUPLICATE_IMPORT
    dup_res = http.post(
        "/v1/imports?as_of=2026-12-12",
        json={
            "import_type": "products_lots",
            "csv_content": csv_text,
            "filename": "products_lots.csv",
        },
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["code"] == "DUPLICATE_IMPORT"

    lots_res = http.get("/v1/lots?as_of=2026-12-12")
    assert lots_res.json()["total"] == 7


def test_import_demo_sales_csv_and_from_s3_key(client) -> None:
    http, repo, s3_adapter = client
    csv_text = (REPO_ROOT / "fixtures" / "demo" / "sales.csv").read_text(encoding="utf-8")
    uploaded_key = s3_adapter.put_raw_csv(
        business_id="BIZ-DEMO-01",
        import_id="preuploaded",
        filename="sales.csv",
        content=csv_text,
    )

    res = http.post(
        "/v1/imports",
        json={
            "import_type": "sales",
            "s3_key": uploaded_key,
            "is_simulated": True,
        },
    )

    assert res.status_code == 201
    body = res.json()
    assert body["accepted"] == 35
    assert body["rejected"] == 0
    assert body["s3_key"] == uploaded_key
    assert len(repo.list_sales(business_id="BIZ-DEMO-01")) == 35


def test_import_reports_row_level_errors_and_skips_duplicate_lot_ids(client) -> None:
    http, _, _ = client
    csv_content = "\n".join(
        [
            "sku,name,lot_id,quantity,unit_cost,unit_price,expires_at",
            "CROISSANT,Croissant Artesanal,LOT-C-01,10,3.00,5.50,2026-12-14",
            "CROISSANT,Croissant Artesanal,LOT-C-01,10,3.00,5.50,2026-12-14",
            "CROISSANT,Croissant Artesanal,LOT-C-02,-4,3.00,5.50,2026-12-14",
            "CROISSANT,Croissant Artesanal,LOT-C-03,8,3.00,5.50,not-a-date",
        ]
    )

    res = http.post(
        "/v1/imports?as_of=2026-12-12",
        json={"import_type": "products_lots", "csv_content": csv_content},
    )

    assert res.status_code == 201
    body = res.json()
    assert body["accepted"] == 1
    assert body["duplicates_skipped"] == 1
    assert body["rejected"] == 2
    assert [err["row"] for err in body["errors"]] == [4, 5]


def test_import_rejects_missing_headers_with_422(client) -> None:
    http, _, _ = client
    bad_csv = "sku,name,lot_id\nCROISSANT,Croissant,LOT-1\n"

    res = http.post(
        "/v1/imports",
        json={"import_type": "products_lots", "csv_content": bad_csv},
    )

    assert res.status_code == 422
    body = res.json()
    assert body["code"] == "INVALID_CSV_HEADERS"
    assert len(body["details"]) == 4
