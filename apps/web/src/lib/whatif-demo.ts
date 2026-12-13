import { formatIsoDateEs, formatPenFromCents } from "./format";
import type {
  CopilotResponse,
  CopilotTone,
  DemandSensitivity,
  DiscountPct,
  InterventionResponse,
  Lot,
  RecommendationResponse,
  ScenarioResponse,
} from "@/types/api";

const CANDIDATE_DISCOUNTS: readonly DiscountPct[] = [0, 10, 20, 30];

/**
 * Simulación determinística local (solo para modo Datos de ejemplo cuando no hay API conectada).
 * Aplica exactamente las fórmulas cerradas del contrato MVP (AT-11) en céntimos enteros PEN.
 */
export function computeDemoScenario(params: {
  lot: Lot;
  forecastId: string;
  discountPct: DiscountPct;
  demandSensitivity: DemandSensitivity;
}): ScenarioResponse {
  const { lot, forecastId, discountPct, demandSensitivity } = params;
  const baseExpectedSold = Math.min(
    lot.quantity,
    lot.risk?.expected_sold_base ?? Math.floor(lot.quantity * 0.6)
  );
  const totalCostCents = lot.quantity * lot.unit_cost_cents;
  const baselineRevenueCents = baseExpectedSold * lot.unit_price_cents;
  const baselineResultCents = baselineRevenueCents - totalCostCents;

  const promotionalPriceCents = Math.round(
    lot.unit_price_cents * (1 - discountPct / 100)
  );
  const feasible = promotionalPriceCents >= lot.unit_cost_cents;

  const demandMultiplier = 1 + demandSensitivity * (discountPct / 100);
  const expectedSold =
    discountPct === 0
      ? baseExpectedSold
      : Math.min(lot.quantity, Math.round(baseExpectedSold * demandMultiplier));
  const remaining = Math.max(0, lot.quantity - expectedSold);
  const revenueCents = expectedSold * promotionalPriceCents;
  const lotResultCents = revenueCents - totalCostCents;
  const incrementalValueCents =
    discountPct === 0 ? 0 : lotResultCents - baselineResultCents;

  return {
    scenario_id: `SCEN-DEMO-${lot.lot_id}-${discountPct}-${String(demandSensitivity).replace(".", "")}`,
    lot_id: lot.lot_id,
    forecast_id: forecastId,
    sku: lot.sku,
    discount_pct: discountPct,
    channel: "store",
    demand_sensitivity: demandSensitivity,
    scenario_type: "hypothetical",
    feasible,
    infeasibility_reason: feasible
      ? null
      : `Precio promocional (${formatPenFromCents(promotionalPriceCents)}) menor al costo unitario (${formatPenFromCents(lot.unit_cost_cents)}).`,
    expected_sold: expectedSold,
    remaining,
    promotional_price_cents: promotionalPriceCents,
    revenue_cents: revenueCents,
    baseline_revenue_cents: baselineRevenueCents,
    total_cost_cents: totalCostCents,
    intervention_cost_cents: 0,
    lot_result_cents: lotResultCents,
    baseline_result_cents: baselineResultCents,
    incremental_value_cents: incrementalValueCents,
    currency: "PEN",
    assumptions: {
      formula: `demanda_escenario = demanda_base * (1 + ${demandSensitivity} * ${discountPct / 100})`,
      promo_window_end: lot.expires_at,
      sku_wide_fefo: true,
      is_hypothetical_sensitivity: true,
    },
  };
}

export function computeDemoRecommendation(params: {
  lot: Lot;
  forecastId: string;
  demandSensitivity: DemandSensitivity;
}): RecommendationResponse {
  const scenarios = CANDIDATE_DISCOUNTS.map((discountPct) =>
    computeDemoScenario({
      lot: params.lot,
      forecastId: params.forecastId,
      discountPct,
      demandSensitivity: params.demandSensitivity,
    })
  );

  const feasibleDiscountScenarios = scenarios.filter(
    (s) => s.feasible && s.discount_pct > 0 && s.incremental_value_cents > 0
  );

  const best =
    feasibleDiscountScenarios.sort(
      (a, b) => b.incremental_value_cents - a.incremental_value_cents
    )[0] ?? scenarios[0];

  return {
    lot_id: params.lot.lot_id,
    forecast_id: params.forecastId,
    recommended_action: best.discount_pct > 0 ? "discount" : "keep_price",
    recommended_scenario_id: best.scenario_id,
    scenario_type: "hypothetical",
    currency: "PEN",
    scenarios,
  };
}

export function computeDemoCopilot(params: {
  lot: Lot;
  scenario: ScenarioResponse;
  tone: CopilotTone;
  channelLabel: "Tienda" | "WhatsApp";
}): CopilotResponse {
  const { lot, scenario, tone, channelLabel } = params;
  const promoPrice = formatPenFromCents(scenario.promotional_price_cents);
  const regularPrice = formatPenFromCents(lot.unit_price_cents);
  const incremental = formatPenFromCents(scenario.incremental_value_cents);
  const expiresLabel = formatIsoDateEs(lot.expires_at);

  const toneIntro =
    tone === "urgente"
      ? `¡Solo hasta el ${expiresLabel}!`
      : tone === "directo"
        ? `Oferta vigente hasta el ${expiresLabel}:`
        : `¡Hola vecino! Aprovecha hoy en nuestra tienda:`;

  const whatsappCopy =
    scenario.discount_pct > 0
      ? `${toneIntro} ${lot.name} con ${scenario.discount_pct}% de descuento: llévalo a ${promoPrice} (antes ${regularPrice}). Stock limitado en vitrina (${scenario.expected_sold} uds proyectadas). ¡Escríbenos para separar el tuyo!`
      : `${toneIntro} ${lot.name} recién salido a ${regularPrice}. Stock disponible hasta el ${expiresLabel}. ¡Te esperamos en tienda!`;

  return {
    scenario_id: scenario.scenario_id,
    explanation: `El lote ${lot.lot_id} (${lot.name}) tiene ${lot.quantity} unidades y vence el ${expiresLabel}. Con un escenario hipotético de ${scenario.discount_pct}% de descuento (${promoPrice}), la venta proyectada sube a ${scenario.expected_sold} unidades, reduciendo la merma remanente a ${scenario.remaining} unidades y generando un valor incremental estimado de ${incremental}.`,
    rescue_plan: [
      `Frenar reposición: pausar nuevos pedidos de ${lot.name} hasta agotar ${lot.lot_id}.`,
      scenario.discount_pct > 0
        ? `Aplicar ${scenario.discount_pct}% de descuento (${promoPrice}) en canal ${channelLabel} respetando el margen sobre costo (${formatPenFromCents(lot.unit_cost_cents)}).`
        : `Mantener el precio regular (${regularPrice}) y priorizar exhibición FEFO en primera fila.`,
      `Compartir el mensaje promocional por WhatsApp/estados hoy mismo y monitorear el cierre del día.`,
    ],
    whatsapp_copy: whatsappCopy,
    model_id: "amazon.nova-micro-v1:0 (demo)",
    used_fallback: true,
    grounded_figures: {
      discount_pct: scenario.discount_pct,
      expected_sold: scenario.expected_sold,
      remaining: scenario.remaining,
      promotional_price_cents: scenario.promotional_price_cents,
      incremental_value_cents: scenario.incremental_value_cents,
      currency: "PEN",
    },
  };
}

export function createDemoIntervention(params: {
  lot: Lot;
  scenario: ScenarioResponse;
  approvedCopy: string;
  modelVersion: string;
}): InterventionResponse {
  return {
    intervention_id: `INT-DEMO-${Date.now().toString(36).toUpperCase()}`,
    scenario_id: params.scenario.scenario_id,
    lot_id: params.lot.lot_id,
    status: "approved",
    approved_at: new Date().toISOString(),
    model_version: params.modelVersion,
    scenario_type: "hypothetical",
    approved_copy: params.approvedCopy,
    notes: `Descuento ${params.scenario.discount_pct}% aprobado en modo demo`,
  };
}
