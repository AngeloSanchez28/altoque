import Papa from "papaparse";
import { z } from "zod";
import { daysBetweenIsoDates, parseDecimalToCents } from "./format";
import type { Lot } from "@/types/api";

export type CsvImportType = "products_lots" | "sales";

export const MAX_CSV_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const REQUIRED_HEADERS: Record<CsvImportType, readonly string[]> = {
  products_lots: [
    "sku",
    "name",
    "lot_id",
    "quantity",
    "unit_cost",
    "unit_price",
    "expires_at",
  ],
  sales: ["sku", "date", "quantity", "unit_price", "discount_pct"],
};

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidCalendarIsoDate, "Fecha inválida (usa formato ISO YYYY-MM-DD)");

const nonNegativeIntSchema = z
  .string()
  .trim()
  .refine((v) => /^\d+$/.test(v), "Debe ser un número entero mayor o igual a 0")
  .transform((v) => Number.parseInt(v, 10));

const positiveCentsSchema = z
  .string()
  .trim()
  .transform((v) => parseDecimalToCents(v))
  .refine((v): v is number => v !== null && v > 0, "Monto inválido (debe ser > 0, ej. 4.50)");

const productsLotsRowSchema = z.object({
  sku: z.string().trim().min(1, "SKU obligatorio"),
  name: z.string().trim().min(1, "Nombre de producto obligatorio"),
  lot_id: z.string().trim().min(1, "ID de lote obligatorio"),
  quantity: nonNegativeIntSchema,
  unit_cost: positiveCentsSchema,
  unit_price: positiveCentsSchema,
  expires_at: isoDateSchema,
});

const salesRowSchema = z.object({
  sku: z.string().trim().min(1, "SKU obligatorio"),
  date: isoDateSchema,
  quantity: nonNegativeIntSchema,
  unit_price: positiveCentsSchema,
  discount_pct: z
    .string()
    .trim()
    .refine((v) => /^\d+(\.\d+)?$/.test(v), "Descuento inválido (0 a 100)")
    .transform((v) => Number.parseFloat(v))
    .refine((v) => v >= 0 && v <= 100, "Descuento fuera de rango (0–100)"),
});

export interface RowFieldError {
  field: string;
  message: string;
}

export interface ValidatedProductsLotRow {
  sku: string;
  name: string;
  lot_id: string;
  quantity: number;
  unit_cost_cents: number;
  unit_price_cents: number;
  expires_at: string;
}

export interface ValidatedSalesRow {
  sku: string;
  date: string;
  quantity: number;
  unit_price_cents: number;
  discount_pct: number;
}

export interface CsvPreviewRow {
  rowNumber: number; // 1-indexed data row (fila 2 en archivo CSV con header)
  raw: Record<string, string>;
  status: "valid" | "error" | "duplicate";
  errors: RowFieldError[];
  parsedLot?: ValidatedProductsLotRow;
  parsedSale?: ValidatedSalesRow;
}

export interface CsvValidationResult {
  importType: CsvImportType;
  filename: string;
  headers: string[];
  missingHeaders: string[];
  fatalError?: string;
  rows: CsvPreviewRow[];
  validCount: number;
  errorCount: number;
  duplicateCount: number;
}

export function validateCsvContent(params: {
  content: string;
  filename: string;
  importType: CsvImportType;
  existingLotIds?: Set<string>;
}): CsvValidationResult {
  const { content, filename, importType, existingLotIds } = params;
  const cleanedContent = content.replace(/^\uFEFF/, "").trim();

  if (!cleanedContent) {
    return {
      importType,
      filename,
      headers: [],
      missingHeaders: [...REQUIRED_HEADERS[importType]],
      fatalError: "El archivo CSV está vacío.",
      rows: [],
      validCount: 0,
      errorCount: 0,
      duplicateCount: 0,
    };
  }

  const parsed = Papa.parse<Record<string, string>>(cleanedContent, {
    header: true,
    skipEmptyLines: "greedy",
    delimitersToGuess: [",", ";", "\t"],
    transformHeader: (h) => h.replace(/^\uFEFF/, "").trim().toLowerCase(),
  });

  const headers = parsed.meta.fields ?? [];
  const required = REQUIRED_HEADERS[importType];
  const missingHeaders = required.filter((col) => !headers.includes(col));

  if (missingHeaders.length > 0) {
    return {
      importType,
      filename,
      headers,
      missingHeaders,
      fatalError: `Faltan columnas obligatorias: ${missingHeaders.join(", ")}.`,
      rows: [],
      validCount: 0,
      errorCount: 0,
      duplicateCount: 0,
    };
  }

  const seenKeys = new Set<string>();
  const rows: CsvPreviewRow[] = [];
  let validCount = 0;
  let errorCount = 0;
  let duplicateCount = 0;

  parsed.data.forEach((rawRow, index) => {
    const rowNumber = index + 1;
    const normalizedRow: Record<string, string> = {};
    for (const key of required) {
      normalizedRow[key] = (rawRow[key] ?? "").trim();
    }

    if (importType === "products_lots") {
      const result = productsLotsRowSchema.safeParse(normalizedRow);
      if (!result.success) {
        errorCount += 1;
        rows.push({
          rowNumber,
          raw: normalizedRow,
          status: "error",
          errors: result.error.issues.map((issue) => ({
            field: String(issue.path[0] ?? "fila"),
            message: issue.message,
          })),
        });
        return;
      }

      const data = result.data;
      const dedupeKey = data.lot_id.toUpperCase();
      if (seenKeys.has(dedupeKey) || existingLotIds?.has(dedupeKey)) {
        duplicateCount += 1;
        rows.push({
          rowNumber,
          raw: normalizedRow,
          status: "duplicate",
          errors: [
            {
              field: "lot_id",
              message: seenKeys.has(dedupeKey)
                ? `Lote ${data.lot_id} duplicado en el archivo`
                : `Lote ${data.lot_id} ya existe en el inventario`,
            },
          ],
        });
        return;
      }

      seenKeys.add(dedupeKey);
      validCount += 1;
      rows.push({
        rowNumber,
        raw: normalizedRow,
        status: "valid",
        errors: [],
        parsedLot: {
          sku: data.sku.toUpperCase(),
          name: data.name,
          lot_id: data.lot_id.toUpperCase(),
          quantity: data.quantity,
          unit_cost_cents: data.unit_cost,
          unit_price_cents: data.unit_price,
          expires_at: data.expires_at,
        },
      });
      return;
    }

    // sales
    const result = salesRowSchema.safeParse(normalizedRow);
    if (!result.success) {
      errorCount += 1;
      rows.push({
        rowNumber,
        raw: normalizedRow,
        status: "error",
        errors: result.error.issues.map((issue) => ({
          field: String(issue.path[0] ?? "fila"),
          message: issue.message,
        })),
      });
      return;
    }

    const data = result.data;
    const dedupeKey = `${data.sku.toUpperCase()}|${data.date}`;
    if (seenKeys.has(dedupeKey)) {
      duplicateCount += 1;
      rows.push({
        rowNumber,
        raw: normalizedRow,
        status: "duplicate",
        errors: [
          {
            field: "sku",
            message: `Venta duplicada para ${data.sku} en ${data.date}`,
          },
        ],
      });
      return;
    }

    seenKeys.add(dedupeKey);
    validCount += 1;
    rows.push({
      rowNumber,
      raw: normalizedRow,
      status: "valid",
      errors: [],
      parsedSale: {
        sku: data.sku.toUpperCase(),
        date: data.date,
        quantity: data.quantity,
        unit_price_cents: data.unit_price,
        discount_pct: data.discount_pct,
      },
    });
  });

  return {
    importType,
    filename,
    headers,
    missingHeaders: [],
    rows,
    validCount,
    errorCount,
    duplicateCount,
  };
}

export function buildDemoLotFromCsvRow(
  row: ValidatedProductsLotRow,
  asOfIso: string
): Lot {
  const days = daysBetweenIsoDates(asOfIso, row.expires_at);
  const isExpired = days < 0;
  const isOutside = days > 3;

  const analysisStatus = isExpired
    ? "expired"
    : isOutside
      ? "outside_horizon"
      : "in_horizon";

  const expectedSoldBase = isExpired || isOutside ? 0 : Math.floor(row.quantity * 0.6);
  const unitsAtRisk = isOutside ? 0 : Math.max(0, row.quantity - expectedSoldBase);
  const estimatedLossCents = unitsAtRisk * row.unit_cost_cents;

  return {
    lot_id: row.lot_id,
    product_id: `PROD-${row.sku}`,
    business_id: "BIZ-DEMO-01",
    sku: row.sku,
    name: row.name,
    quantity: row.quantity,
    received_at: asOfIso,
    expires_at: row.expires_at,
    unit_cost_cents: row.unit_cost_cents,
    unit_price_cents: row.unit_price_cents,
    status: isExpired ? "expired" : "fit",
    analysis_status: analysisStatus,
    currency: "PEN",
    risk: {
      forecast_id: "FCST-DEMO-20261212",
      units_at_risk: unitsAtRisk,
      expected_sold_base: expectedSoldBase,
      estimated_loss_cents: estimatedLossCents,
      analysis_status: analysisStatus,
    },
  };
}

export const SAMPLE_PRODUCTS_LOTS_CSV = `sku,name,lot_id,quantity,unit_cost,unit_price,expires_at
TRADITIONAL-BAGUETTE,Baguette Tradicional,LOT-BAG-01,25,2.50,4.50,2026-12-14
TRADITIONAL-BAGUETTE,Baguette Tradicional,LOT-BAG-02,40,2.50,4.50,2026-12-16
CROISSANT,Croissant Artesanal,LOT-CRO-01,30,3.20,6.00,2026-12-15
PAIN-AU-CHOCOLAT,Pan con Chocolate,LOT-PAC-01,18,3.60,6.50,2026-12-15
BAGUETTE,Baguette Clásico,LOT-BGC-01,15,2.00,3.80,2026-12-16
BANETTE,Pan Banette,LOT-BAN-01,10,2.60,4.80,2026-12-11`;

export const SAMPLE_SALES_CSV = `sku,date,quantity,unit_price,discount_pct
TRADITIONAL-BAGUETTE,2026-11-29,26,4.50,0
TRADITIONAL-BAGUETTE,2026-11-30,19,4.50,0
TRADITIONAL-BAGUETTE,2026-12-01,20,4.50,0
TRADITIONAL-BAGUETTE,2026-12-02,18,4.50,0
TRADITIONAL-BAGUETTE,2026-12-03,21,4.50,0
TRADITIONAL-BAGUETTE,2026-12-04,23,4.50,0
TRADITIONAL-BAGUETTE,2026-12-05,27,4.50,0
TRADITIONAL-BAGUETTE,2026-12-06,25,4.50,0
TRADITIONAL-BAGUETTE,2026-12-07,22,4.50,0
TRADITIONAL-BAGUETTE,2026-12-08,18,4.50,0
TRADITIONAL-BAGUETTE,2026-12-09,16,4.50,0
TRADITIONAL-BAGUETTE,2026-12-10,19,4.50,0
TRADITIONAL-BAGUETTE,2026-12-11,21,4.50,0
TRADITIONAL-BAGUETTE,2026-12-12,24,4.50,0
TRADITIONAL-BAGUETTE,2026-12-13,20,4.50,0
CROISSANT,2026-11-29,16,6.00,0
CROISSANT,2026-11-30,11,6.00,0
CROISSANT,2026-12-01,12,6.00,0
CROISSANT,2026-12-02,10,6.00,0
CROISSANT,2026-12-03,13,6.00,0
CROISSANT,2026-12-04,14,6.00,0
CROISSANT,2026-12-05,17,6.00,0
CROISSANT,2026-12-06,15,6.00,0
CROISSANT,2026-12-07,14,6.00,0
CROISSANT,2026-12-08,12,6.00,0
CROISSANT,2026-12-09,10,6.00,0
CROISSANT,2026-12-10,11,6.00,0
CROISSANT,2026-12-11,13,6.00,0
CROISSANT,2026-12-12,15,6.00,0
CROISSANT,2026-12-13,12,6.00,0
PAIN-AU-CHOCOLAT,2026-11-29,10,6.50,0
PAIN-AU-CHOCOLAT,2026-11-30,7,6.50,0
PAIN-AU-CHOCOLAT,2026-12-01,7,6.50,0
PAIN-AU-CHOCOLAT,2026-12-02,6,6.50,0
PAIN-AU-CHOCOLAT,2026-12-03,8,6.50,0
PAIN-AU-CHOCOLAT,2026-12-04,9,6.50,0
PAIN-AU-CHOCOLAT,2026-12-05,11,6.50,0
PAIN-AU-CHOCOLAT,2026-12-06,9,6.50,0
PAIN-AU-CHOCOLAT,2026-12-07,8,6.50,0
PAIN-AU-CHOCOLAT,2026-12-08,7,6.50,0
PAIN-AU-CHOCOLAT,2026-12-09,6,6.50,0
PAIN-AU-CHOCOLAT,2026-12-10,7,6.50,0
PAIN-AU-CHOCOLAT,2026-12-11,8,6.50,0
PAIN-AU-CHOCOLAT,2026-12-12,9,6.50,0
PAIN-AU-CHOCOLAT,2026-12-13,7,6.50,0
BAGUETTE,2026-11-29,8,3.80,0
BAGUETTE,2026-11-30,5,3.80,0
BAGUETTE,2026-12-01,6,3.80,0
BAGUETTE,2026-12-02,5,3.80,0
BAGUETTE,2026-12-03,6,3.80,0
BAGUETTE,2026-12-04,7,3.80,0
BAGUETTE,2026-12-05,9,3.80,0
BAGUETTE,2026-12-06,7,3.80,0
BAGUETTE,2026-12-07,6,3.80,0
BAGUETTE,2026-12-08,5,3.80,0
BAGUETTE,2026-12-09,5,3.80,0
BAGUETTE,2026-12-10,6,3.80,0
BAGUETTE,2026-12-11,7,3.80,0
BAGUETTE,2026-12-12,6,3.80,0
BAGUETTE,2026-12-13,5,3.80,0
BANETTE,2026-11-29,7,4.80,0
BANETTE,2026-11-30,4,4.80,0
BANETTE,2026-12-01,5,4.80,0
BANETTE,2026-12-02,4,4.80,0
BANETTE,2026-12-03,5,4.80,0
BANETTE,2026-12-04,6,4.80,0
BANETTE,2026-12-05,7,4.80,0
BANETTE,2026-12-06,6,4.80,0
BANETTE,2026-12-07,5,4.80,0
BANETTE,2026-12-08,4,4.80,0
BANETTE,2026-12-09,4,4.80,0
BANETTE,2026-12-10,5,4.80,0
BANETTE,2026-12-11,5,4.80,0
BANETTE,2026-12-12,6,4.80,0
BANETTE,2026-12-13,5,4.80,0`;
