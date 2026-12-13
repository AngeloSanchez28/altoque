import rawFixtures from "../../../../fixtures/mock_responses.json";
import { classifyLotRiskLevel } from "./format";
import type { KpiSummary, Lot, MockResponsesPayload } from "@/types/api";

export const MOCK_FIXTURES = rawFixtures as unknown as MockResponsesPayload;

/**
 * Calcula los KPIs de riesgo y recuperación estimada (hipotética) en enteros de céntimos PEN.
 */
export function computeKpiSummary(lots: Lot[], asOfIso: string): KpiSummary {
  let capitalAtRiskCents = 0;
  let unitsAtRiskFefo = 0;
  let criticalLotsCount = 0;

  for (const lot of lots) {
    const level = classifyLotRiskLevel(lot, asOfIso);
    if (level === "high" || level === "medium") {
      criticalLotsCount += 1;
      const units = lot.risk?.units_at_risk ?? 0;
      const loss = lot.risk?.estimated_loss_cents ?? units * lot.unit_cost_cents;
      unitsAtRiskFefo += units;
      capitalAtRiskCents += loss;
    }
  }

  // Estimación hipotética conservadora de recuperación (~67% del capital en riesgo)
  const estimatedRecoveryCents = Math.round(capitalAtRiskCents * 0.675);

  return {
    capital_at_risk_cents: capitalAtRiskCents,
    estimated_recovery_cents: estimatedRecoveryCents,
    critical_lots_count: criticalLotsCount,
    units_at_risk_fefo: unitsAtRiskFefo,
    scenario_type: "hypothetical",
  };
}
