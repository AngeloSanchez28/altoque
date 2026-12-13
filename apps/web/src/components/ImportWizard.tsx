"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  CopyX,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Loader2,
  Upload,
} from "lucide-react";
import { ApiClientError } from "@/lib/api";
import {
  MAX_CSV_SIZE_BYTES,
  REQUIRED_HEADERS,
  SAMPLE_PRODUCTS_LOTS_CSV,
  SAMPLE_SALES_CSV,
  buildDemoLotFromCsvRow,
  validateCsvContent,
  type CsvImportType,
  type CsvValidationResult,
} from "@/lib/csv-validation";
import { useInventory } from "@/lib/inventory-store";
import { cn } from "@/lib/utils";

const MAX_PREVIEW_ROWS = 10;

export function ImportWizard() {
  const { lots, meta, isImporting, submitImport } = useInventory();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [importType, setImportType] = useState<CsvImportType>("products_lots");
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [rawCsvContent, setRawCsvContent] = useState<string>("");
  const [validation, setValidation] = useState<CsvValidationResult | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [confirmedStats, setConfirmedStats] = useState<{
    filename: string;
    accepted: number;
    rejected: number;
    duplicates: number;
    importType: CsvImportType;
    fromApi: boolean;
  } | null>(null);

  const existingLotIds = new Set(lots.map((l) => l.lot_id.toUpperCase()));

  const processCsvText = (content: string, filename: string, type: CsvImportType) => {
    setFileError(null);
    setRawCsvContent(content);
    const result = validateCsvContent({
      content,
      filename,
      importType: type,
      existingLotIds: type === "products_lots" ? existingLotIds : undefined,
    });
    setValidation(result);
    setStep(2);
    setConfirmedStats(null);
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    setFileError(null);

    const isCsvName = file.name.toLowerCase().endsWith(".csv");
    const isCsvMime =
      file.type === "" ||
      file.type === "text/csv" ||
      file.type === "application/vnd.ms-excel" ||
      file.type === "text/plain";

    if (!isCsvName && !isCsvMime) {
      setFileError(
        "Formato no soportado. Sube un archivo .csv (UTF-8 con separador coma o punto y coma)."
      );
      return;
    }

    if (file.size > MAX_CSV_SIZE_BYTES) {
      setFileError(
        "El archivo supera el límite de 5 MB. Divide tu inventario en lotes más pequeños."
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      processCsvText(text, file.name, importType);
    };
    reader.onerror = () => {
      setFileError("No se pudo leer el archivo seleccionado. Intenta nuevamente.");
    };
    reader.readAsText(file, "UTF-8");
  };

  const handleDownloadTemplate = () => {
    const csv =
      importType === "products_lots"
        ? SAMPLE_PRODUCTS_LOTS_CSV
        : SAMPLE_SALES_CSV;
    const filename =
      importType === "products_lots" ? "products_lots.csv" : "sales.csv";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleLoadSample = () => {
    const csv =
      importType === "products_lots"
        ? SAMPLE_PRODUCTS_LOTS_CSV
        : SAMPLE_SALES_CSV;
    const filename =
      importType === "products_lots"
        ? "products_lots_ejemplo.csv"
        : "sales_ejemplo.csv";
    processCsvText(csv, filename, importType);
  };

  const handleReset = () => {
    setValidation(null);
    setFileError(null);
    setStep(1);
    setConfirmedStats(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleConfirmImport = async () => {
    if (!validation || validation.validCount === 0 || validation.fatalError) {
      return;
    }

    setFileError(null);

    const demoNewLots =
      validation.importType === "products_lots"
        ? validation.rows
            .filter((row) => row.status === "valid" && row.parsedLot)
            .map((row) => buildDemoLotFromCsvRow(row.parsedLot!, meta.as_of))
        : [];

    try {
      const summary = await submitImport({
        importType: validation.importType,
        csvContent: rawCsvContent,
        filename: validation.filename,
        demoNewLots,
        validCount: validation.validCount,
        errorCount: validation.errorCount,
        duplicateCount: validation.duplicateCount,
      });
      setConfirmedStats(summary);
      setStep(3);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : "No se pudo completar la importación en el servidor. Intenta nuevamente.";
      setFileError(message);
    }
  };

  const previewRows = validation ? validation.rows.slice(0, MAX_PREVIEW_ROWS) : [];

  return (
    <section
      aria-label="Asistente de importación CSV"
      className="rounded-lg border border-pale-sage bg-sheet-white"
    >
      {/* Cabecera + Stepper */}
      <div className="border-b border-pale-sage p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-bark">
              Asistente de importación CSV
            </h2>
            <p className="text-[13px] text-slate-ink">
              Validación en cliente con PapaParse + Zod antes de enviar a la API.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 rounded-md border border-pale-sage bg-surface-low px-3 py-1.5 text-xs font-medium text-bark hover:bg-surface-container focus:outline-none focus:ring-2 focus:ring-canopy"
            >
              <FlaskConical className="h-3.5 w-3.5 text-canopy" aria-hidden={true} />
              <span>Cargar CSV de ejemplo</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 rounded-md border border-pale-sage bg-sheet-white px-3 py-1.5 text-xs font-medium text-canopy hover:border-canopy hover:bg-soft-canopy focus:outline-none focus:ring-2 focus:ring-canopy"
            >
              <Download className="h-3.5 w-3.5" aria-hidden={true} />
              <span>Descargar plantilla CSV</span>
            </button>
          </div>
        </div>

        {/* Stepper de 3 pasos */}
        <ol
          aria-label="Pasos de importación"
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          {[
            { num: 1, title: "1. Cargar archivo" },
            { num: 2, title: "2. Validar filas" },
            { num: 3, title: "3. Confirmar" },
          ].map((item) => {
            const isCurrent = step === item.num;
            const isDone = step > item.num;
            return (
              <li
                key={item.num}
                aria-current={isCurrent ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium",
                  isCurrent && "border-canopy bg-soft-canopy text-canopy",
                  isDone && "border-pale-sage bg-surface-low text-bark",
                  !isCurrent &&
                    !isDone &&
                    "border-pale-sage/70 bg-sheet-white text-muted-slate"
                )}
              >
                {isDone ? (
                  <CheckCircle2 className="h-4 w-4 text-canopy shrink-0" aria-hidden={true} />
                ) : (
                  <span
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                      isCurrent
                        ? "bg-canopy text-on-canopy"
                        : "bg-surface-container text-slate-ink"
                    )}
                  >
                    {item.num}
                  </span>
                )}
                <span>{item.title}</span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Cuerpo del Wizard */}
      <div className="p-5 space-y-5">
        {/* Selector de tipo de CSV */}
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold uppercase tracking-[0.6px] text-slate-ink">
            Tipo de archivo a importar
          </legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                {
                  id: "products_lots",
                  label: "Productos y lotes (products_lots.csv)",
                },
                {
                  id: "sales",
                  label: "Ventas históricas (sales.csv)",
                },
              ] as const
            ).map((option) => {
              const active = importType === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setImportType(option.id);
                    if (step !== 1) handleReset();
                  }}
                  className={cn(
                    "rounded-md border px-3.5 py-2 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-canopy",
                    active
                      ? "border-canopy bg-canopy text-on-canopy"
                      : "border-pale-sage bg-surface-low text-bark hover:bg-surface-container"
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-slate">
            Columnas obligatorias:{" "}
            <code className="rounded bg-surface-container px-1.5 py-0.5 text-[11px] text-bark">
              {REQUIRED_HEADERS[importType].join(", ")}
            </code>
          </p>
        </fieldset>

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors",
            isDragging
              ? "border-canopy bg-soft-canopy/60"
              : "border-sage-mist bg-surface-low hover:border-canopy/60"
          )}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-sheet-white border border-pale-sage text-canopy">
            <Upload className="h-5 w-5" aria-hidden={true} />
          </div>
          <p className="mt-3 text-sm font-semibold text-bark">
            Arrastra tu archivo {importType === "products_lots" ? "products_lots.csv" : "sales.csv"} aquí
          </p>
          <p className="mt-1 text-xs text-slate-ink">
            Máx. 5 MB · UTF-8 (con o sin BOM) · Separador coma o punto y coma · Fechas ISO (YYYY-MM-DD) · Montos en S/
          </p>
          <input
            ref={fileInputRef}
            id="csv-file-input"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => handleFile(e.target.files?.[0])}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 inline-flex items-center gap-2 rounded-md bg-canopy px-4 py-2 text-sm font-medium text-on-canopy hover:bg-canopy-hover focus:outline-none focus:ring-2 focus:ring-canopy focus:ring-offset-2"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden={true} />
            <span>Seleccionar CSV</span>
          </button>
        </div>

        {/* Error de archivo */}
        {fileError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#B91C1C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{fileError}</span>
          </div>
        )}

        {/* Resultado de validación (Paso 2) */}
        {validation && step === 2 && (
          <div className="space-y-4">
            {validation.fatalError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#B91C1C]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
                <div>
                  <p className="font-semibold">Error de estructura en {validation.filename}</p>
                  <p className="mt-0.5">{validation.fatalError}</p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs font-semibold uppercase tracking-[0.6px] text-slate-ink">
                    Preview de primeras {Math.min(validation.rows.length, MAX_PREVIEW_ROWS)} filas · {validation.filename}
                  </p>
                  <p className="text-xs text-muted-slate tabular-nums">
                    {validation.rows.length} filas analizadas
                  </p>
                </div>

                <div className="overflow-x-auto rounded-md border border-pale-sage">
                  <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-pale-sage bg-surface-low font-semibold uppercase tracking-[0.5px] text-slate-ink">
                        <th scope="col" className="px-3 py-2.5">Fila</th>
                        {REQUIRED_HEADERS[validation.importType].map((col) => (
                          <th key={col} scope="col" className="px-3 py-2.5">
                            {col}
                          </th>
                        ))}
                        <th scope="col" className="px-3 py-2.5">Validación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-pale-sage/60">
                      {previewRows.map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={cn(
                            row.status === "error" && "bg-[#FEF2F2]/60",
                            row.status === "duplicate" && "bg-[#FFFBEB]/70"
                          )}
                        >
                          <td className="px-3 py-2.5 font-mono tabular-nums text-muted-slate">
                            #{row.rowNumber}
                          </td>
                          {REQUIRED_HEADERS[validation.importType].map((col) => {
                            const hasFieldError = row.errors.some(
                              (err) => err.field === col
                            );
                            return (
                              <td
                                key={col}
                                className={cn(
                                  "px-3 py-2.5 tabular-nums",
                                  hasFieldError
                                    ? "font-semibold text-[#B91C1C] underline decoration-wavy"
                                    : "text-bark"
                                )}
                              >
                                {row.raw[col] || "—"}
                              </td>
                            );
                          })}
                          <td className="px-3 py-2.5">
                            {row.status === "valid" ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-pale-sage bg-soft-canopy px-2 py-0.5 text-[11px] font-medium text-canopy">
                                <CheckCircle2 className="h-3 w-3" aria-hidden={true} />
                                <span>Válido</span>
                              </span>
                            ) : row.status === "duplicate" ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
                                  <CopyX className="h-3 w-3" aria-hidden={true} />
                                  <span>Duplicado</span>
                                </span>
                                <p className="text-[11px] text-[#B45309]">
                                  {row.errors[0]?.message}
                                </p>
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-medium text-[#B91C1C]">
                                  <AlertCircle className="h-3 w-3" aria-hidden={true} />
                                  <span>Error</span>
                                </span>
                                <p className="text-[11px] text-[#B91C1C]">
                                  {row.errors
                                    .map((e) => `${e.field}: ${e.message}`)
                                    .join(" · ")}
                                </p>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pie de resumen y acciones */}
                <div className="flex flex-col gap-3 rounded-md border border-pale-sage bg-surface-low p-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm font-medium text-bark tabular-nums">
                    <span className="text-canopy">{validation.validCount} válidas</span>
                    {" · "}
                    <span className="text-[#B91C1C]">{validation.errorCount} errores</span>
                    {" · "}
                    <span className="text-[#B45309]">
                      {validation.duplicateCount} duplicados
                    </span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleReset}
                      className="rounded-md border border-pale-sage bg-sheet-white px-4 py-2 text-sm font-medium text-bark hover:bg-surface-container focus:outline-none focus:ring-2 focus:ring-canopy"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={validation.validCount === 0 || isImporting}
                      onClick={() => void handleConfirmImport()}
                      className="inline-flex items-center gap-2 rounded-md bg-canopy px-4 py-2 text-sm font-medium text-on-canopy hover:bg-canopy-hover disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-canopy focus:ring-offset-2"
                    >
                      {isImporting && (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden={true} />
                      )}
                      <span>
                        {isImporting
                          ? "Enviando a la API..."
                          : `Confirmar e importar filas válidas (${validation.validCount})`}
                      </span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Confirmación (Paso 3) */}
        {step === 3 && confirmedStats && (
          <div
            role="status"
            className="rounded-lg border border-pale-sage bg-soft-canopy p-5 space-y-3"
          >
            <div className="flex items-start gap-3">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-canopy"
                aria-hidden={true}
              />
              <div>
                <h3 className="text-sm font-semibold text-bark">
                  {confirmedStats.fromApi
                    ? `Importación guardada en AlToque (${confirmedStats.filename})`
                    : `Importación aplicada en modo Datos de ejemplo (${confirmedStats.filename})`}
                </h3>
                <p className="mt-1 text-sm text-slate-ink tabular-nums">
                  Se aceptaron <strong>{confirmedStats.accepted}</strong> filas válidas, se rechazaron{" "}
                  <strong>{confirmedStats.rejected}</strong> con error y se omitieron{" "}
                  <strong>{confirmedStats.duplicates}</strong> duplicadas.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Link
                href="/inventario"
                className="inline-flex items-center rounded-md bg-canopy px-4 py-2 text-xs font-medium text-on-canopy hover:bg-canopy-hover"
              >
                Ver inventario actualizado
              </Link>
              <Link
                href="/"
                className="inline-flex items-center rounded-md border border-pale-sage bg-sheet-white px-4 py-2 text-xs font-medium text-bark hover:bg-surface-low"
              >
                Volver al Inicio
              </Link>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-medium text-canopy underline underline-offset-4 hover:text-canopy-hover"
              >
                Importar otro archivo
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
