# AlToque Backend API (`backend/`)

API serverless en **Python 3.12 + FastAPI + Pydantic v2 + Mangum** sobre AWS Lambda, API Gateway HTTP API, DynamoDB (single-table), S3 privado, Amazon SageMaker Runtime y Amazon Bedrock Runtime.

## Endpoints `/v1` implementados
- `GET /v1/health` — Estado operativo, moneda `PEN` y zona horaria `America/Lima`.
- `GET /v1/products` — Listado de productos por negocio/SKU.
- `GET /v1/lots` y `POST /v1/lots` — Gestion de lotes en centimos `PEN` con clasificacion de horizonte `D+1..D+3` (`in_horizon`, `outside_horizon`, `expired`, `unfit`).
- `POST /v1/imports` — Ingesta CSV (`products_lots` / `sales`) hacia S3 `raw/` y DynamoDB con validacion por fila, limite de 5 SKUs y deduplicacion SHA-256 (`409`).
- `POST /v1/forecasts` — Pronostico `D+1..D+3` via Amazon SageMaker Runtime (`503` explicito ante fallo) y motor FEFO sin doble conteo.
- `POST /v1/scenarios` y `POST /v1/recommendations` — Simulador What-If (`0/10/20/30%`, sensibilidad hipotetica `0.5/1.0/1.5`, FEFO por SKU, restriccion de precio sobre costo y `keep_price` si ninguna opcion mejora).
- `POST /v1/copilot` — Explicacion y copy WhatsApp en Amazon Bedrock (Converse API) sin alterar `grounded_figures`.
- `POST /v1/interventions` — Registro auditable de aprobacion comercial.

## Arranque local y verificacion QA
Desde `backend/`:

```powershell
uv sync
uv run ruff check .
uv run pytest -v
uv run uvicorn altoque_api.main:app --reload --port 8000
```

Para conectar `apps/web` contra el backend local, configurar en `apps/web/.env.local`:
- `NEXT_PUBLIC_API_URL=http://localhost:8000`
- `NEXT_PUBLIC_USE_FIXTURES=false`

## Despliegue y cierre de costos AWS
Ver guia completa en [infra/README.md](./infra/README.md) (`preflight.ps1`, `sam build`, `sam deploy` con `CorsAllowOrigin` acotado al dominio de Amplify, alerta AWS Budgets USD 2 y `sam delete` al cerrar la hackathon).
