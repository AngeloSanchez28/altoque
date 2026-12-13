import type { components } from "./api.generated";

export type Currency = components["schemas"]["Currency"];
export type LotStatus = components["schemas"]["LotStatus"];
export type AnalysisStatus = components["schemas"]["AnalysisStatus"];
export type DiscountPct = components["schemas"]["DiscountPct"];
export type DemandSensitivity = components["schemas"]["DemandSensitivity"];
export type ErrorDetail = components["schemas"]["ErrorDetail"];
export type ErrorResponse = components["schemas"]["ErrorResponse"];
export type HealthResponse = components["schemas"]["HealthResponse"];
export type ImportResponse = components["schemas"]["ImportResponse"];
export type Product = components["schemas"]["Product"];
export type ProductListResponse = components["schemas"]["ProductListResponse"];
export type LotRiskSummary = components["schemas"]["LotRiskSummary"];
export type Lot = components["schemas"]["Lot"];
export type LotListResponse = components["schemas"]["LotListResponse"];
export type ForecastResponse = components["schemas"]["ForecastResponse"];
export type SkuForecast = components["schemas"]["SkuForecast"];
export type ScenarioResponse = components["schemas"]["ScenarioResponse"];
export type RecommendationResponse =
  components["schemas"]["RecommendationResponse"];
export type CopilotResponse = components["schemas"]["CopilotResponse"];
export type InterventionResponse =
  components["schemas"]["InterventionResponse"];
export type CopilotTone = "directo" | "cercano" | "urgente";

export type RiskLevel =
  | "high"
  | "medium"
  | "low"
  | "outside_horizon"
  | "expired"
  | "unfit";

export interface DemoMeta {
  is_simulated: boolean;
  badge_label: string;
  business_id: string;
  business_name: string;
  as_of: string;
  as_of_display: string;
  timezone: string;
  currency: Currency;
  model_version: string;
}

export interface KpiSummary {
  capital_at_risk_cents: number;
  estimated_recovery_cents: number;
  critical_lots_count: number;
  units_at_risk_fefo: number;
  scenario_type: "hypothetical";
}

export interface MockResponsesPayload {
  meta: DemoMeta;
  health: HealthResponse;
  products: ProductListResponse;
  lots: LotListResponse;
  kpi_summary: KpiSummary;
  forecast: ForecastResponse;
}
