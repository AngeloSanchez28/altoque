import boto3
from botocore.exceptions import ClientError

from altoque_api.config import get_settings
from altoque_api.schemas.errors import APIError, ErrorDetail


class S3StorageAdapter:
    """Private S3 adapter for raw CSV uploads and reads."""

    def __init__(self, *, bucket_name: str, region_name: str) -> None:
        self._bucket_name = bucket_name
        self._client = boto3.client("s3", region_name=region_name)

    def put_raw_csv(
        self,
        *,
        business_id: str,
        import_id: str,
        filename: str,
        content: str,
    ) -> str:
        safe_name = filename.replace("\\", "/").split("/")[-1] or "import.csv"
        key = f"raw/{business_id}/{import_id}/{safe_name}"
        try:
            self._client.put_object(
                Bucket=self._bucket_name,
                Key=key,
                Body=content.encode("utf-8"),
                ContentType="text/csv; charset=utf-8",
            )
        except ClientError as exc:
            raise APIError(
                status_code=503,
                code="S3_UNAVAILABLE",
                message="No se pudo almacenar el archivo CSV en S3.",
            ) from exc
        return key

    def get_csv_content(self, *, s3_key: str) -> str:
        try:
            response = self._client.get_object(Bucket=self._bucket_name, Key=s3_key)
            raw_bytes: bytes = response["Body"].read()
            return raw_bytes.decode("utf-8-sig")
        except ClientError as exc:
            error_code = exc.response.get("Error", {}).get("Code")
            if error_code in ("NoSuchKey", "404"):
                raise APIError(
                    status_code=404,
                    code="S3_OBJECT_NOT_FOUND",
                    message=f"No se encontro el archivo '{s3_key}' en S3.",
                    details=[ErrorDetail(field="s3_key", message="Objeto S3 inexistente")],
                ) from exc
            raise APIError(
                status_code=503,
                code="S3_UNAVAILABLE",
                message="No se pudo leer el archivo CSV desde S3.",
            ) from exc


def get_s3_adapter() -> S3StorageAdapter:
    settings = get_settings()
    return S3StorageAdapter(
        bucket_name=settings.s3_bucket_name,
        region_name=settings.aws_region,
    )
