"use client";

import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { formatPenFromCents } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  DiscountPct,
  RecommendationResponse,
  ScenarioResponse,
} from "@/types/api";

interface ComparisonPanelProps {
  unitCostCents: number;
  unitPriceCents: number;
  activeScenario: ScenarioResponse;
  recommendation: RecommendationResponse;
  onSelectDiscount: (discountPct: DiscountPct) => void;
}

export function ComparisonPanel({
  unitCostCents,
  unitPriceCents,
  activeScenario,
  recommendation,
  onSelectDiscount,
}: ComparisonPanelProps) {
  const baseScenario =
    recommendation.scenarios.find((s) => s.discount_pct === 0) ?? activeScenario;

  const isPositiveGain = activeScenario.incremental_value_cents > 0;
  const isRecommendedSelected =
    activeScenario.scenario_id === recommendation.recommended_scenario_id;

  return (
    <section
      aria-label="Comparativa de escenarios Base vs Simulado"
      className="rounded-lg border border-pale-sage bg-sheet-white p-5 space-y-5"
    >
      {/* Cabecera */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-bark">
            Comparativa económica (Base 0% vs. Simulado)
          </h3>
          <p className="text-xs text-slate-ink">
            {recommendation.recommended_action === "keep_price"
              ? "Ningún descuento factible supera al escenario base: se recomienda mantener precio (0%)."
              : "Recálculo FEFO en céntimos enteros PEN bajo el mismo stock inicial."}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-medium text-[#92400E]">
          <FlaskConical className="h-3 w-3" aria-hidden={true} />
          <span>Escenario hipotético</span>
        </span>
      </div>

      {/* Tarjetas lado a lado */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Escenario Base 0% */}
        <article className="rounded-lg border border-pale-sage bg-surface-low p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-slate-ink">
              Sin promoción
            </p>
            <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-[11px] font-medium text-bark tabular-nums">
              Base 0% · {formatPenFromCents(unitPriceCents)}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <dt className="text-muted-slate">Unidades salvadas</dt>
              <dd className="mt-0.5 text-lg font-bold tabular-nums text-bark">
                {baseScenario.expected_sold} uds
              </dd>
            </div>
            <div>
              <dt className="text-muted-slate">Merma remanente</dt>
              <dd className="mt-0.5 text-lg font-bold tabular-nums text-[#B91C1C]">
                {baseScenario.remaining} uds
              </dd>
            </div>
            <div className="col-span-2 border-t border-pale-sage/70 pt-2.5">
              <dt className="text-muted-slate">Ingreso proyectado (Base)</dt>
              <dd className="mt-0.5 text-xl font-bold tabular-nums text-bark">
                {formatPenFromCents(baseScenario.revenue_cents)}
              </dd>
            </div>
          </dl>
        </article>

        {/* Escenario Simulado / Óptimo */}
        <article
          className={cn(
            "rounded-lg border p-4 space-y-3",
            !activeScenario.feasible
              ? "border-[#FCA5A5] bg-[#FEF2F2]"
              : isRecommendedSelected && activeScenario.discount_pct > 0
                ? "border-canopy bg-soft-canopy/60"
                : "border-pale-sage bg-sheet-white"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.7px] text-canopy">
              {isRecommendedSelected && activeScenario.discount_pct > 0 && (
                <Sparkles className="h-3.5 w-3.5" aria-hidden={true} />
              )}
              <span>
                {isRecommendedSelected && activeScenario.discount_pct > 0
                  ? "Óptimo FEFO"
                  : "Escenario simulado"}
              </span>
            </p>
            <span className="rounded-full bg-canopy px-2.5 py-0.5 text-[11px] font-medium text-on-canopy tabular-nums">
              {activeScenario.discount_pct}% ·{" "}
              {formatPenFromCents(activeScenario.promotional_price_cents)}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <dt className="text-muted-slate">Unidades salvadas</dt>
              <dd className="mt-0.5 text-lg font-bold tabular-nums text-bark">
                {activeScenario.expected_sold} uds
              </dd>
            </div>
            <div>
              <dt className="text-muted-slate">Merma remanente</dt>
              <dd className="mt-0.5 text-lg font-bold tabular-nums text-bark">
                {activeScenario.remaining} uds
              </dd>
            </div>
            <div className="col-span-2 border-t border-pale-sage/70 pt-2.5 flex items-end justify-between gap-2">
              <div>
                <dt className="text-muted-slate">Ingreso proyectado</dt>
                <dd className="mt-0.5 text-xl font-bold tabular-nums text-bark">
                  {formatPenFromCents(activeScenario.revenue_cents)}
                </dd>
              </div>
              <div className="text-right">
                <dt className="text-muted-slate">Valor incremental</dt>
                <dd
                  className={cn(
                    "mt-0.5 inline-flex items-center gap-1 text-sm font-bold tabular-nums",
                    !activeScenario.feasible
                      ? "text-[#B91C1C]"
                      : isPositiveGain
                        ? "text-canopy"
                        : "text-slate-ink"
                  )}
                >
                  {isPositiveGain && activeScenario.feasible && (
                    <TrendingUp className="h-4 w-4" aria-hidden={true} />
                  )}
                  <span>
                    {activeScenario.incremental_value_cents > 0 ? "+" : ""}
                    {formatPenFromCents(activeScenario.incremental_value_cents)} frente a base
                  </span>
                </dd>
              </div>
            </div>
          </dl>

          {!activeScenario.feasible && activeScenario.infeasibility_reason && (
            <p className="flex items-start gap-1.5 text-xs font-medium text-[#991B1B]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden={true} />
              <span>{activeScenario.infeasibility_reason}</span>
            </p>
          )}
        </article>
      </div>

      {/* Tabla matriz de escenarios candidatos */}
      <div className="overflow-x-auto rounded-md border border-pale-sage">
        <table className="w-full min-w-[540px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-pale-sage bg-surface-low font-semibold uppercase tracking-[0.5px] text-slate-ink">
              <th scope="col" className="px-3.5 py-2.5">Descuento</th>
              <th scope="col" className="px-3 py-2.5 text-right">Precio (S/)</th>
              <th scope="col" className="px-3 py-2.5 text-right">Salvadas</th>
              <th scope="col" className="px-3 py-2.5 text-right">Margen unit.</th>
              <th scope="col" className="px-3 py-2.5 text-right">Valor inc.</th>
              <th scope="col" className="px-3.5 py-2.5 text-right">Factibilidad</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-pale-sage/60">
            {recommendation.scenarios.map((scen) => {
              const isSelected = scen.discount_pct === activeScenario.discount_pct;
              const isOptimal =
                scen.scenario_id === recommendation.recommended_scenario_id;
              const unitMarginCents =
                scen.promotional_price_cents - unitCostCents;

              return (
                <tr
                  key={scen.scenario_id}
                  onClick={() => onSelectDiscount(scen.discount_pct)}
                  className={cn(
                    "cursor-pointer transition-colors",
                    isSelected ? "bg-soft-canopy/70" : "hover:bg-surface-low"
                  )}
                >
                  <td className="px-3.5 py-2.5 font-semibold text-bark tabular-nums">
                    {scen.discount_pct === 0 ? "Base 0%" : `${scen.discount_pct}%`}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-bark">
                    {formatPenFromCents(scen.promotional_price_cents)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-bark">
                    {scen.expected_sold} uds
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2.5 text-right tabular-nums font-medium",
                      unitMarginCents < 0 ? "text-[#B91C1C]" : "text-slate-ink"
                    )}
                  >
                    {formatPenFromCents(unitMarginCents)}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2.5 text-right tabular-nums font-semibold",
                      scen.incremental_value_cents > 0
                        ? "text-canopy"
                        : "text-slate-ink"
                    )}
                  >
                    {scen.incremental_value_cents > 0 ? "+" : ""}
                    {formatPenFromCents(scen.incremental_value_cents)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {!scen.feasible ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-medium text-[#B91C1C]">
                        <AlertTriangle className="h-3 w-3" aria-hidden={true} />
                        <span>Bajo costo</span>
                      </span>
                    ) : isOptimal ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-canopy bg-canopy px-2 py-0.5 text-[11px] font-medium text-on-canopy">
                        <Sparkles className="h-3 w-3" aria-hidden={true} />
                        <span>Óptimo</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-pale-sage bg-soft-canopy px-2 py-0.5 text-[11px] font-medium text-canopy">
                        <CheckCircle2 className="h-3 w-3" aria-hidden={true} />
                        <span>Factible</span>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
