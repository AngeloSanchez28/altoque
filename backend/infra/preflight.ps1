param(
    [string]$Region = "us-east-1",
    [string]$BedrockModelId = "amazon.nova-micro-v1:0"
)

$ErrorActionPreference = "Continue"

Write-Host "=== AlToque AWS Preflight Check (AT-02) ==="
Write-Host "Region objetivo: $Region"
Write-Host ""

$awsCmd = Get-Command aws -ErrorAction SilentlyContinue
$samCmd = Get-Command sam -ErrorAction SilentlyContinue

if (-not $awsCmd) {
    Write-Host "[FALLO] AWS CLI no esta instalado o no figura en PATH."
    exit 1
}
Write-Host "[OK] AWS CLI: $(aws --version 2>&1)"

if (-not $samCmd) {
    Write-Host "[AVISO] AWS SAM CLI no esta instalado o no figura en PATH. Instalalo antes de ejecutar sam build/deploy."
} else {
    Write-Host "[OK] SAM CLI: $(sam --version 2>&1)"
}

Write-Host ""
Write-Host "--- 1. Identidad IAM activa ---"
aws sts get-caller-identity --output json
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FALLO] No hay credenciales AWS validas configuradas (ejecuta aws configure o aws sso login)."
    exit 1
}

Write-Host ""
Write-Host "--- 2. Verificacion de modelo Bedrock ($BedrockModelId) ---"
aws bedrock get-foundation-model --region $Region --model-identifier $BedrockModelId --query "modelDetails.{modelId:modelId,status:modelLifecycle.status}" --output json 2>&1

Write-Host ""
Write-Host "--- 3. Endpoints SageMaker existentes ---"
aws sagemaker list-endpoints --region $Region --max-results 10 --output json 2>&1

Write-Host ""
Write-Host "--- 4. Presupuestos AWS Budgets existentes ---"
$accountId = (aws sts get-caller-identity --query "Account" --output text)
if ($accountId) {
    aws budgets describe-budgets --account-id $accountId --query "Budgets[].{Name:BudgetName,Limit:BudgetLimit.Amount,Unit:BudgetLimit.Unit}" --output json 2>&1
}

Write-Host ""
Write-Host "=== Fin del preflight. Recordatorio: AWS Budgets alerta al 50% (USD 1) y 100% (USD 2), pero NO bloquea gasto automaticamente. ==="
