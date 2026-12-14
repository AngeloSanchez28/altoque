param(
    [string]$OutputZip = "..\dist\altoque-api-lambda.zip"
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendRoot = (Resolve-Path (Join-Path $scriptDir "..")).Path
$srcDir = Join-Path $backendRoot "src"
$requirementsFile = Join-Path $srcDir "requirements.txt"
$buildDir = Join-Path $backendRoot "dist\lambda_build"
$zipFullPath = [System.IO.Path]::GetFullPath((Join-Path $scriptDir $OutputZip))
$zipParent = Split-Path -Parent $zipFullPath

Write-Host "=== Empaquetado AWS Lambda Python 3.12 (x86_64 Linux) + Mangum ==="
Write-Host "Backend root: $backendRoot"

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    Write-Error "uv no esta instalado o no figura en PATH."
    exit 1
}

if (Test-Path $buildDir) {
    Remove-Item -Recurse -Force $buildDir
}
New-Item -ItemType Directory -Force -Path $buildDir | Out-Null
New-Item -ItemType Directory -Force -Path $zipParent | Out-Null

Write-Host "1. Instalando wheels Linux x86_64 para Python 3.12 (sin Docker)..."
uv pip install `
    --python-platform x86_64-manylinux_2_28 `
    --python-version 3.12 `
    --only-binary :all: `
    --target $buildDir `
    -r $requirementsFile

if ($LASTEXITCODE -ne 0) {
    Write-Error "Fallo la instalacion de dependencias Linux para Lambda."
    exit 1
}

Write-Host "2. Copiando paquete altoque_api..."
Copy-Item -Recurse -Force (Join-Path $srcDir "altoque_api") (Join-Path $buildDir "altoque_api")

Get-ChildItem -Path $buildDir -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force

Write-Host "3. Comprimiendo artefacto ZIP POSIX (/) en $zipFullPath..."
if (Test-Path $zipFullPath) {
    Remove-Item -Force $zipFullPath
}

$pyZipScript = @'
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(src):
        for fname in sorted(files):
            full = os.path.join(root, fname)
            arc = os.path.relpath(full, src).replace(os.sep, "/")
            info = zipfile.ZipInfo(arc)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            with open(full, "rb") as fh:
                zf.writestr(info, fh.read())
'@
$pyZipScript | python - $buildDir $zipFullPath
if ($LASTEXITCODE -ne 0) {
    Write-Error "Fallo la compresion POSIX del paquete Lambda."
    exit 1
}

$sizeMb = [Math]::Round((Get-Item $zipFullPath).Length / 1MB, 2)
Write-Host ""
Write-Host "[OK] Paquete Lambda listo: $zipFullPath ($sizeMb MB)"
Write-Host "     Runtime: Python 3.12 (x86_64)"
Write-Host "     Handler: altoque_api.main.handler"
