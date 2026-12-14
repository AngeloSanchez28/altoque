<div align="center">

# 🌱 AlToque

**Rescata tu inventario antes de que venza.**

Copiloto predictivo 100% serverless en AWS que transforma ventas e inventario perecible en decisiones comerciales concretas para reducir la merma.

[![Demo en vivo](https://img.shields.io/badge/Demo%20en%20vivo-AWS%20Amplify-104336?style=for-the-badge)](https://altoque.amplify.app/)
[![Stack](https://img.shields.io/badge/AWS-Serverless-FF9900?style=for-the-badge)](#arquitectura-en-aws)
[![Frontend](https://img.shields.io/badge/Frontend-Next.js%20%7C%20TypeScript-000000?style=for-the-badge)](#stack-tecnológico)
[![Backend](https://img.shields.io/badge/Backend-FastAPI%20%7C%20Python%203.12-009688?style=for-the-badge)](#stack-tecnológico)

</div>

---

## Enlaces de entrega

- **Aplicación web funcional (AWS Amplify):** https://altoque.amplify.app/
- **Video de presentación (≤ 5 min):** _[Agregar enlace del video final aquí]_
- **Contrato OpenAPI v1:** [`contracts/openapi.yaml`](./contracts/openapi.yaml)
- **Fixtures CSV de prueba:** [`fixtures/demo/`](./fixtures/demo/)

---

## 1. El problema: la merma silenciosa

Los minimarkets, bodegas y panaderías pierden entre un **10% y 20% de su margen** en productos perecibles que vencen en vitrina sin venderse. Sin herramientas de analítica ni ERP, el encargado descubre demasiado tarde qué lotes corren riesgo de quedarse sin salida y qué descuento aplicar sin perder dinero por debajo del costo.

## 2. La solución: AlToque

**AlToque** guía al encargado en un flujo operativo claro y rápido:

**Importar CSV → Pronosticar (3 días) → Detectar riesgo → Simular descuentos → Actuar con WhatsApp**

1. **Ingesta CSV con validación (`/importar`):** carga archivos `products_lots.csv` y `sales.csv`, valida columnas, fechas ISO (`YYYY-MM-DD`), montos en soles (`PEN`) y duplicados antes de guardar en S3 y DynamoDB.
2. **Pronóstico a 3 días y priorización (`/` y `/rescate`):** predice las ventas esperadas de los próximos 3 días vía **Amazon SageMaker** y asigna la demanda a los lotes por orden de vencimiento (FEFO sin doble conteo), bloqueando automáticamente lotes vencidos o no aptos.
3. **Simulador de descuentos (`/rescate/detalle`):** compara el escenario base (`0%`) contra `10%`, `20%` y `30%` bajo sensibilidad hipotética explícita (`0.5`, `1.0`, `1.5`), respetando siempre la regla de **no vender por debajo del costo unitario**.
4. **Plan y mensaje promocional con Amazon Bedrock:** traduce las cifras exactas calculadas por el optimizador (sin alterarlas ni inventar números) en un plan accionable (*qué compra frenar*, explicación sencilla y copy editable listo para **WhatsApp**).
5. **Aprobación humana auditable:** registra la decisión comercial aprobada en DynamoDB (`POST /v1/interventions`).

---

## 3. Arquitectura en AWS (100% Serverless)

```mermaid
flowchart LR
    U["Usuario (Desktop / Móvil)"] --> AMP["AWS Amplify Hosting<br/>Next.js Static Export"]
    AMP -->|HTTPS + CORS| APIGW["Amazon API Gateway<br/>HTTP API (/v1)"]
    APIGW --> LAMBDA["AWS Lambda<br/>Python 3.12 · FastAPI + Mangum"]
    LAMBDA --> DDB["Amazon DynamoDB<br/>Single-Table On-Demand"]
    LAMBDA --> S3["Amazon S3<br/>Bucket privado (CSV raw/)"]
    LAMBDA --> SM["Amazon SageMaker<br/>Serverless Inference"]
    LAMBDA --> BR["Amazon Bedrock<br/>Converse API (Nova Micro/Lite)"]
    LAMBDA --> CW["Amazon CloudWatch<br/>Logs (retención 7 días)"]
```

| Servicio AWS | Rol en AlToque |
|---|---|
| **AWS Amplify Hosting** | Despliegue HTTPS del frontend web (`apps/web`, exportación estática `out/`). |
| **Amazon API Gateway (HTTP API)** | Exposición segura de `/v1/*` con CORS restringido al dominio de Amplify. |
| **AWS Lambda (Python 3.12)** | Ejecución serverless de la API FastAPI + Mangum, motor FEFO y optimizador. |
| **Amazon DynamoDB** | Persistencia single-table On-Demand de productos, lotes, ventas, pronósticos, escenarios e intervenciones. |
| **Amazon S3** | Almacenamiento privado con cifrado SSE-S3 y bloqueo de acceso público para copias inmutables de CSV (`raw/`). |
| **Amazon SageMaker** | Entrenamiento y despliegue Serverless Inference del modelo de pronóstico de demanda a 3 días. |
| **Amazon Bedrock** | Generación bajo demanda de explicación comercial, plan de rescate y copy promocional para WhatsApp. |
| **AWS IAM & Budgets** | Roles de mínimo privilegio y alerta de presupuesto para mantener costos cercanos a \$0. |

---

## 4. Stack tecnológico y estructura del repositorio

- **Frontend (`apps/web/`):** Next.js 15 (App Router, exportación estática), TypeScript, Tailwind CSS, Lucide Icons, TanStack Query, Recharts, PapaParse, Zod y `openapi-typescript`.
- **Backend (`backend/`):** Python 3.12, FastAPI, Pydantic v2, Mangum, boto3, pytest, moto y AWS SAM (`backend/infra/template.yaml`).
- **Contratos y Fixtures (`contracts/`, `fixtures/`):** OpenAPI 3.1.0 (`contracts/openapi.yaml`), contrato de inferencia y archivos CSV de prueba alineados al dominio de panadería.

```text
AlToque/
├── amplify.yml                   # Configuración de build monorepo para AWS Amplify
├── apps/web/                     # Aplicación web Next.js + TypeScript
│   ├── src/app/                  # Rutas: /, /inventario, /importar, /rescate, /rescate/detalle
│   ├── src/components/           # AppShell, KPIStat, LotTable, ImportWizard, ForecastChart, ScenarioSlider, ComparisonPanel, CopilotCard
│   ├── src/lib/                  # Cliente API, TanStack Query, validación CSV, formateo PEN en céntimos
│   └── src/types/                # Tipos TypeScript generados desde contracts/openapi.yaml
├── backend/                      # API serverless FastAPI + AWS SAM
│   ├── infra/                    # template.yaml, preflight.ps1 y guía de despliegue SAM
│   ├── src/altoque_api/          # Routers, schemas, motor FEFO, optimizador, adaptadores AWS
│   └── tests/                    # Tests unitarios, integración y QA E2E/seguridad
├── contracts/                    # openapi.yaml e inference_contract.json
└── fixtures/                     # CSV de ejemplo (products_lots.csv, sales.csv) y mock_responses.json
```

---

## 5. Endpoints principales (`/v1`)

| Método y Ruta | Descripción |
|---|---|
| `GET /v1/health` | Estado operativo del servicio, moneda `PEN` y zona horaria `America/Lima`. |
| `GET /v1/products` | Listado de productos registrados por negocio y filtro opcional `sku`. |
| `GET /v1/lots` · `POST /v1/lots` | Consulta y registro de lotes con montos en céntimos enteros `PEN` y estado de vigencia. |
| `POST /v1/imports` | Ingesta CSV (`products_lots` o `sales`) hacia S3 y DynamoDB con validación por fila y deduplicación SHA-256. |
| `POST /v1/forecasts` | Pronóstico de demanda a 3 días vía SageMaker Runtime y cálculo de unidades en riesgo FEFO. |
| `POST /v1/scenarios` · `POST /v1/recommendations` | Simulación What-If (`0%`, `10%`, `20%`, `30%`) y recomendación óptima respetando costo mínimo. |
| `POST /v1/copilot` | Explicación comercial, plan de rescate y mensaje de WhatsApp vía Amazon Bedrock con cifras verificadas. |
| `POST /v1/interventions` | Registro auditable de la decisión aprobada por el encargado. |

---

## 6. Transparencia de datos y supuestos

- **Datos históricos:** el pipeline predictivo utiliza el dataset abierto de Kaggle *French Bakery Daily Sales* con división estrictamente cronológica sin fuga temporal (`train / val / test`) para 5 SKUs de panadería (`TRADITIONAL-BAGUETTE`, `CROISSANT`, `PAIN-AU-CHOCOLAT`, `COUPE`, `BANETTE`).
- **Fixtures comerciales:** costos unitarios, precios de venta en `PEN`, stock inicial y fechas de vencimiento en [`fixtures/demo/`](./fixtures/demo/) son datos simulados para demostración e integración.
- **Simulación de descuentos:** las respuestas a descuentos (`0%`, `10%`, `20%`, `30%`) se calculan con supuestos explícitos de sensibilidad hipotética (`0.5`, `1.0`, `1.5`) y no representan elasticidad causal calibrada. Toda decisión requiere aprobación humana.
- **Integridad financiera y sanitaria:** todos los montos se procesan en **enteros de céntimos `PEN`** (sin `float`), está prohibido recomendar precios por debajo del costo unitario, y los lotes vencidos o no aptos quedan bloqueados (`409 Conflict`).

---

## 7. Cómo ejecutar el proyecto localmente

### Backend (`backend/`)

```powershell
cd backend
uv sync
uv run ruff check .
uv run pytest -v
uv run uvicorn altoque_api.main:app --reload --port 8000
```

### Frontend (`apps/web/`)

```powershell
cd apps/web
npm install
```

Crea `apps/web/.env.local` (basado en [`apps/web/.env.example`](./apps/web/.env.example)):

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_USE_FIXTURES=false
```

*(Para probar la interfaz sin levantar el backend, usa `NEXT_PUBLIC_USE_FIXTURES=true`.)*

```powershell
npm run dev
# Verificación de tipos, lint y compilación estática:
npm run typecheck
npm run lint
npm run build
```

### Despliegue AWS (SAM + Amplify)

- **Backend:** ver guía paso a paso en [`backend/infra/README.md`](./backend/infra/README.md) (`preflight.ps1`, `sam build`, `sam deploy` con `CorsAllowOrigin` y limpieza `sam delete`).
- **Frontend:** conectar el repositorio en AWS Amplify Hosting con `Root directory: apps/web` (el archivo [`amplify.yml`](./amplify.yml) compila y publica `out/`) y configurar `NEXT_PUBLIC_API_URL` + `NEXT_PUBLIC_USE_FIXTURES=false`.

---

## 8. Equipo

- **Juan Gutierrez** — Ciencia de Datos / Machine Learning (Dataset, entrenamiento y SageMaker)
- **James Huaman Zumaeta** — Backend & Infraestructura AWS (FastAPI, SAM, DynamoDB, S3, Bedrock, QA)
- **Angelo Sanchez Silvestre** — Frontend & Despliegue Web (Next.js, TypeScript, UX/UI, AWS Amplify)
