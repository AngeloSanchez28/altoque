# Infraestructura AWS — AlToque Backend (AWS SAM)

Plantilla serverless de minimo privilegio para la hackathon (`AT-02`).

## Recursos incluidos en `template.yaml`
- **API Gateway HTTP API (`AlToqueHttpApi`):** CORS restringido al parametro `CorsAllowOrigin` y logs de acceso en CloudWatch (retencion 7 dias).
- **Lambda Python 3.12 (`AlToqueApiFunction`):** Ejecuta FastAPI mediante `Mangum` (`altoque_api.main.handler`), expone `GET /v1/health` y proxy `ANY /v1/{proxy+}`.
- **DynamoDB (`AlToqueTable`):** Single-table (`PK`, `SK`), modo `PAY_PER_REQUEST`, cifrado SSE activado.
- **S3 (`AlToqueDataBucket`):** Bucket privado (`BlockPublicAcls/Policy`), cifrado `AES256` y ciclo de vida de 30 dias para `raw/`.
- **IAM minimo privilegio:** Permisos acotados a los ARN exactos de la tabla DynamoDB, bucket S3, endpoints `altoque-*` de SageMaker y `bedrock:InvokeModel`.
- **AWS Budgets (`AlToqueMonthlyBudget`):** Si se envia `BudgetAlertEmail`, crea alertas de USD 1 (50% actual) y USD 2 (100% proyectado). Nota: Budgets notifica pero no detiene consumo automaticamente.
- **Etiquetas:** Todos los recursos llevan `Project=AlToque` y `Stage=<Stage>`.

## 1. Preflight AWS (antes de desplegar)
1. Verificar instalacion de `aws` CLI y `sam` CLI.
2. Configurar credenciales locales (`aws configure` o `aws sso login`), nunca commitear llaves ni `samconfig.toml`.
3. Ejecutar desde `backend/infra`:

```powershell
.\preflight.ps1 -Region us-east-1 -BedrockModelId amazon.nova-micro-v1:0
```

## 2. Build y Deploy base (`/v1/health`)
Copiar `samconfig.toml.example` a `samconfig.toml` (ignorado en Git), completar `BudgetAlertEmail` y ejecutar desde `backend/infra`:

```powershell
sam validate --lint
sam build --template-file template.yaml
sam deploy --config-file samconfig.toml
```

Verificar la URL devuelta en el output `HealthEndpointUrl`:

```powershell
Invoke-RestMethod -Uri "<HealthEndpointUrl>"
```

## 3. Cierre post-hackathon (control de costos)
1. Eliminar cualquier endpoint de SageMaker que no sea Serverless o que ya no se requiera.
2. Eliminar el stack completo al finalizar la evaluacion:

```powershell
sam delete --stack-name altoque-backend-hackathon --region us-east-1
```

3. Revisar AWS Billing y Cost Explorer para confirmar costo residual cero.
