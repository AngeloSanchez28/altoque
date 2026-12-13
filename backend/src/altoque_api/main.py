from datetime import UTC, datetime
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from mangum import Mangum
from pydantic import BaseModel

from altoque_api.config import get_settings
from altoque_api.routers import catalog, copilot, forecasts, imports, scenarios
from altoque_api.schemas.errors import APIError, ErrorDetail, ErrorResponse


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    timezone: str
    currency: str
    timestamp: str


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="AlToque API",
        version=settings.app_version,
        docs_url="/v1/docs",
        openapi_url="/v1/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-Request-Id"],
    )

    @app.exception_handler(APIError)
    async def api_error_handler(request: Request, exc: APIError) -> JSONResponse:
        request_id = request.headers.get("X-Request-Id") or str(uuid4())
        payload = ErrorResponse(
            code=exc.code,
            message=exc.message,
            details=exc.details,
            request_id=request_id,
        )
        return JSONResponse(status_code=exc.status_code, content=payload.model_dump())

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        request_id = request.headers.get("X-Request-Id") or str(uuid4())
        details = [
            ErrorDetail(
                field=".".join(str(part) for part in err.get("loc", ())),
                message=str(err.get("msg", "Invalid input")),
            )
            for err in exc.errors()
        ]
        payload = ErrorResponse(
            code="VALIDATION_ERROR",
            message="Los datos enviados no cumplen el contrato de la API.",
            details=details,
            request_id=request_id,
        )
        return JSONResponse(status_code=422, content=payload.model_dump())

    @app.get("/v1/health", response_model=HealthResponse, tags=["Health"])
    async def get_health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service="altoque-api",
            version=settings.app_version,
            timezone=settings.default_timezone,
            currency=settings.default_currency,
            timestamp=datetime.now(UTC).isoformat(),
        )

    app.include_router(catalog.router)
    app.include_router(imports.router)
    app.include_router(forecasts.router)
    app.include_router(scenarios.router)
    app.include_router(copilot.router)

    return app


app = create_app()
handler = Mangum(app, lifespan="off")
