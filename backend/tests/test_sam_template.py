import json
from pathlib import Path
from typing import Any

import yaml

from altoque_api.main import handler

BACKEND_ROOT = Path(__file__).resolve().parents[1]
TEMPLATE_PATH = BACKEND_ROOT / "infra" / "template.yaml"


class _CloudFormationLoader(yaml.SafeLoader):
    """YAML loader that preserves CloudFormation intrinsic tags as dicts."""


for _tag in ("!Ref", "!Sub", "!GetAtt", "!Not", "!Equals"):
    _CloudFormationLoader.add_constructor(
        _tag,
        lambda loader, node, tag=_tag: {
            tag: loader.construct_sequence(node)
            if isinstance(node, yaml.SequenceNode)
            else loader.construct_scalar(node)
        },
    )


def _load_template() -> dict[str, Any]:
    return yaml.load(TEMPLATE_PATH.read_text(encoding="utf-8"), Loader=_CloudFormationLoader)


def test_sam_template_defines_core_serverless_resources_and_runtime() -> None:
    tpl = _load_template()

    assert tpl["Transform"] == "AWS::Serverless-2016-10-31"
    assert tpl["Globals"]["Function"]["Runtime"] == "python3.12"
    assert tpl["Globals"]["Function"]["Tags"]["Project"] == "AlToque"

    resources = tpl["Resources"]
    for name in (
        "AlToqueHttpApi",
        "AlToqueTable",
        "AlToqueDataBucket",
        "AlToqueApiFunction",
        "AlToqueApiLogGroup",
        "AlToqueHttpApiLogGroup",
        "AlToqueMonthlyBudget",
    ):
        assert name in resources

    fn_props = resources["AlToqueApiFunction"]["Properties"]
    assert fn_props["Handler"] == "altoque_api.main.handler"
    assert fn_props["PackageType"] == "Zip"
    assert fn_props["CodeUri"] == "../src"
    assert (BACKEND_ROOT / "src" / "requirements.txt").is_file()
    assert (BACKEND_ROOT / "infra" / "build_lambda_zip.ps1").is_file()
    env_vars = fn_props["Environment"]["Variables"]
    assert "BEDROCK_ALLOW_LABELED_FALLBACK" in env_vars
    assert fn_props["Events"]["HealthEndpoint"]["Properties"]["Path"] == "/v1/health"
    assert fn_props["Events"]["HealthEndpoint"]["Properties"]["Method"] == "GET"


def test_sam_template_enforces_security_least_privilege_and_cost_controls() -> None:
    tpl = _load_template()
    resources = tpl["Resources"]

    table_props = resources["AlToqueTable"]["Properties"]
    assert table_props["BillingMode"] == "PAY_PER_REQUEST"
    assert table_props["SSESpecification"]["SSEEnabled"] is True
    key_names = [k["AttributeName"] for k in table_props["KeySchema"]]
    assert key_names == ["PK", "SK"]

    bucket_props = resources["AlToqueDataBucket"]["Properties"]
    pab = bucket_props["PublicAccessBlockConfiguration"]
    assert pab["BlockPublicAcls"] is True
    assert pab["BlockPublicPolicy"] is True
    assert pab["IgnorePublicAcls"] is True
    assert pab["RestrictPublicBuckets"] is True

    statements = resources["AlToqueApiFunction"]["Properties"]["Policies"][0]["Statement"]
    by_sid = {stmt["Sid"]: stmt for stmt in statements}
    assert "*" not in by_sid["DynamoDBTableAccess"]["Resource"]
    assert "*" not in by_sid["S3DataBucketAccess"]["Resource"]
    assert by_sid["SageMakerInvokeEndpoint"]["Action"] == ["sagemaker:InvokeEndpoint"]
    assert by_sid["BedrockInvokeEconomicModel"]["Action"] == ["bedrock:InvokeModel"]

    assert resources["AlToqueApiLogGroup"]["Properties"]["RetentionInDays"] == 7
    assert resources["AlToqueHttpApiLogGroup"]["Properties"]["RetentionInDays"] == 7

    budget = resources["AlToqueMonthlyBudget"]["Properties"]["Budget"]
    assert budget["BudgetLimit"]["Amount"] == 2
    assert budget["BudgetLimit"]["Unit"] == "USD"


def test_mangum_handler_serves_v1_health_http_api_v2_event() -> None:
    event = {
        "version": "2.0",
        "routeKey": "GET /v1/health",
        "rawPath": "/v1/health",
        "rawQueryString": "",
        "headers": {"host": "example.execute-api.us-east-1.amazonaws.com"},
        "requestContext": {
            "accountId": "123456789012",
            "apiId": "demoapi",
            "domainName": "example.execute-api.us-east-1.amazonaws.com",
            "domainPrefix": "example",
            "http": {
                "method": "GET",
                "path": "/v1/health",
                "protocol": "HTTP/1.1",
                "sourceIp": "127.0.0.1",
                "userAgent": "pytest",
            },
            "requestId": "req-at02-health",
            "routeKey": "GET /v1/health",
            "stage": "$default",
            "time": "12/Dec/2026:22:00:00 +0000",
            "timeEpoch": 1797112800000,
        },
        "isBase64Encoded": False,
    }

    response = handler(event, None)

    assert response["statusCode"] == 200
    body = json.loads(response["body"])
    assert body["status"] == "ok"
    assert body["service"] == "altoque-api"
    assert body["timezone"] == "America/Lima"
    assert body["currency"] == "PEN"
