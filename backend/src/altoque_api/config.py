from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "local"
    app_version: str = "0.1.0"
    default_business_id: str = "BIZ-DEMO-01"
    default_timezone: str = "America/Lima"
    default_currency: str = "PEN"
    cors_allow_origins: str = "http://localhost:3000,http://localhost:5173"

    aws_region: str = "us-east-1"
    dynamodb_table_name: str = "altoque-main-dev"
    s3_bucket_name: str = "altoque-data-dev"
    sagemaker_endpoint_name: str = ""
    bedrock_model_id: str = "amazon.nova-micro-v1:0"
    bedrock_allow_labeled_fallback: bool = False

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_allow_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
