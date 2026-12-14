# Infraestructura AWS — AlToque Backend (Lambda + Mangum + AWS SAM)

Plantilla serverless de minimo privilegio y empaquetador Linux Python 3.12 para la hackathon.

## Recursos incluidos en `template.yaml`
- **API Gateway HTTP API (`AlToqueHttpApi`):** CORS restringido al parametro `CorsAllowOrigin` y logs de acceso en CloudWatch (retencion 7 dias).
- **Lambda Python 3.12 (`AlToqueApiFunction`):** Ejecuta FastAPI mediante `Mangum` (`altoque_api.main.handler`), expone `GET /v1/health` y proxy `ANY /v1/{proxy+}`.
- **DynamoDB (`AlToqueTable`):** Single-table (`PK`, `SK`), modo `PAY_PER_REQUEST`, cifrado SSE activado.
- **S3 (`AlToqueDataBucket`):** Bucket privado (`BlockPublicAcls/Policy`), cifrado `AES256` y ciclo de vida de 30 dias para `raw/`.
- **IAM minimo privilegio:** Permisos acotados a los ARN exactos de la tabla DynamoDB, bucket S3, endpoints `altoque-*` de SageMaker y `bedrock:InvokeModel`.
- **AWS Budgets (`AlToqueMonthlyBudget`):** Si se envia `BudgetAlertEmail`, crea alertas de USD 1 (50% actual) y USD 2 (100% proyectado). Nota: Budgets notifica pero no detiene consumo automaticamente.
- **Etiquetas:** Todos los recursos llevan `Project=AlToque` y `Stage=<Stage>`.

## Opcion A: Despliegue completo con AWS SAM CLI (recomendado)
1. Ejecutar preflight desde `backend/infra`:

```powershell
.\preflight.ps1 -Region us-east-1 -BedrockModelId amazon.nova-micro-v1:0
```

2. Copiar `samconfig.toml.example` a `samconfig.toml` (ignorado en Git), completar `CorsAllowOrigin` (URL de Amplify), `SageMakerEndpointName` y `BudgetAlertEmail`, y desplegar:

```powershell
sam validate --lint
sam build --use-container --template-file template.yaml
sam deploy --config-file samconfig.toml
```

*(En Windows se recomienda `--use-container` para compilar wheels Linux x86_64 de `pydantic-core`).*

## Opcion B: Empaquetado ZIP Linux directo (sin SAM CLI ni Docker)
Genera `backend/dist/altoque-api-lambda.zip` listo para subir desde la consola de AWS Lambda o `aws lambda update-function-code`:

```powershell
.\build_lambda_zip.ps1
```

Configuracion en AWS Lambda:
- **Runtime:** `Python 3.12` · **Arquitectura:** `x86_64`
- **Handler:** `altoque_api.main.handler`
- **Timeout:** `30 s` · **Memoria:** `512 MB`
- **Variables de entorno:** `APP_ENV`, `DEFAULT_BUSINESS_ID`, `DEFAULT_TIMEZONE=America/Lima`, `DEFAULT_CURRENCY=PEN`, `CORS_ALLOW_ORIGINS`, `DYNAMODB_TABLE_NAME`, `S3_BUCKET_NAME`, `SAGEMAKER_ENDPOINT_NAME`, `BEDROCK_MODEL_ID=amazon.nova-micro-v1:0`, `BEDROCK_ALLOW_LABELED_FALLBACK=false`.
- **API Gateway HTTP API:** Conectar integracion Lambda con rutas `GET /v1/health` y `ANY /v1/{proxy+}`.

## Verificacion post-despliegue
```powershell
Invoke-RestMethod -Uri "<ApiBaseUrl>/v1/health"
```

## Cierre post-hackathon (control de costos)
1. Eliminar cualquier endpoint de SageMaker que ya no se requiera.
2. Eliminar el stack completo al finalizar la evaluacion:

```powershell
sam delete --stack-name altoque-backend-hackathon --region us-east-1
```

3. Revisar AWS Billing y Cost Explorer para confirmar costo residual cero.
