import type { Lot, RiskLevel } from "@/types/api";

/**
 * Helper único para formatear montos en PEN desde enteros de céntimos.
 * Evita errores de punto flotante en visualización.
 */
export function formatPenFromCents(cents: number): string {
  const safeCents = Math.round(cents);
  const isNegative = safeCents < 0;
  const absCents = Math.abs(safeCents);
  const soles = Math.floor(absCents / 100);
  const remainder = absCents % 100;
  const solesFormatted = soles.toLocaleString("en-US");
  const centsFormatted = String(remainder).padStart(2, "0");
  return `${isNegative ? "-" : ""}S/ ${solesFormatted}.${centsFormatted}`;
}

/**
 * Convierte un monto decimal (ej. "4.50" o "4,50") a céntimos enteros.
 */
export function parseDecimalToCents(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }
  const [wholePart, fracPart = ""] = normalized.split(".");
  const whole = Number.parseInt(wholePart, 10);
  const frac = Number.parseInt(fracPart.padEnd(2, "0"), 10);
  if (Number.isNaN(whole) || Number.isNaN(frac)) {
    return null;
  }
  return whole * 100 + frac;
}

/**
 * Calcula diferencia exacta en días calendario entre dos fechas ISO (YYYY-MM-DD).
 */
export function daysBetweenIsoDates(asOfIso: string, expiresAtIso: string): number {
  const [ay, am, ad] = asOfIso.split("-").map(Number);
  const [ey, em, ed] = expiresAtIso.split("-").map(Number);
  const asOfUtc = Date.UTC(ay, am - 1, ad);
  const expUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((expUtc - asOfUtc) / 86_400_000);
}

/**
 * Formatea fecha ISO YYYY-MM-DD a DD/MM/YYYY para lectura en español (Perú).
 */
export function formatIsoDateEs(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatExpiryCountdown(daysToExpire: number): string {
  if (daysToExpire < -1) {
    return `Vencido · Hace ${Math.abs(daysToExpire)} días`;
  }
  if (daysToExpire === -1) {
    return "Vencido · Ayer";
  }
  if (daysToExpire === 0) {
    return "Vence hoy (D+0)";
  }
  if (daysToExpire === 1) {
    return "En 1 día (D+1)";
  }
  if (daysToExpire <= 3) {
    return `En ${daysToExpire} días (D+${daysToExpire})`;
  }
  return `En ${daysToExpire} días (>3 días)`;
}

export function classifyLotRiskLevel(lot: Lot, asOfIso: string): RiskLevel {
  const days = daysBetweenIsoDates(asOfIso, lot.expires_at);
  if (lot.status === "expired" || lot.analysis_status === "expired" || days < 0) {
    return "expired";
  }
  if (
    lot.status === "unfit" ||
    lot.status === "withdrawn" ||
    lot.analysis_status === "unfit"
  ) {
    return "unfit";
  }
  if (lot.analysis_status === "outside_horizon" || days > 3) {
    return "outside_horizon";
  }

  const unitsAtRisk = lot.risk?.units_at_risk ?? 0;
  const lossCents = lot.risk?.estimated_loss_cents ?? 0;

  if (unitsAtRisk > 0 && (days <= 2 || lossCents >= 2500)) {
    return "high";
  }
  if (unitsAtRisk > 0) {
    return "medium";
  }
  return "low";
}

export function getSanitaryStatusLabel(lot: Lot, asOfIso: string): {
  label: "Apto" | "No apto";
  isFit: boolean;
} {
  const risk = classifyLotRiskLevel(lot, asOfIso);
  const isFit = risk !== "expired" && risk !== "unfit";
  return {
    label: isFit ? "Apto" : "No apto",
    isFit,
  };
}
