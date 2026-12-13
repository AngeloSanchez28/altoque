"use client";

import React from "react";
import {
  AlertCircle,
  FlaskConical,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { formatPenFromCents } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DemandSensitivity, DiscountPct } from "@/types/api";

export type PromoChannelLabel = "Tienda" | "WhatsApp";

const DISCOUNT_OPTIONS: readonly DiscountPct[] = [0, 10, 20, 30];

const SENSITIVITY_OPTIONS: {
  value: DemandSensitivity;
  label: string;
}[] = [
  { value: 0.5, label: "Baja (0.5)" },
  { value: 1.0, label: "Media (1.0)" },
  { value: 1.5, label: "Alta (1.5)" },
];

interface ScenarioSliderProps {
  discountPct: DiscountPct;
  recommendedDiscountPct: DiscountPct | null;
  channel: PromoChannelLabel;
  sensitivity: DemandSensitivity;
  unitCostCents: number;
  isSimulating: boolean;
  errorMessage: string | null;
  onDiscountChange: (value: DiscountPct) => void;
  onChannelChange: (value: PromoChannelLabel) => void;
  onSensitivityChange: (value: DemandSensitivity) => void;
}

export function ScenarioSlider({
  discountPct,
  recommendedDiscountPct,
  channel,
  sensitivity,
  unitCostCents,
  isSimulating,
  errorMessage,
  onDiscountChange,
  onChannelChange,
  onSensitivityChange,
}: ScenarioSliderProps) {
  const sliderIndex = DISCOUNT_OPTIONS.indexOf(discountPct);

  return (
    <section
      aria-label="Simulador What-If de descuentos"
      className="rounded-lg border border-pale-sage bg-sheet-white p-5 space-y-5"
    >
      {/* Cabecera */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-canopy">
            Optimizador FEFO · Simulador What-If
          </p>
          <h2 className="mt-1 text-lg font-semibold leading-7 tracking-[-0.2px] text-bark">
            Simulador What-If de descuentos
          </h2>
          <p className="text-[13px] text-slate-ink">
            Compara el escenario base (0%) frente a 10%, 20% y 30% con sensibilidad hipotética explícita.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          {isSimulating && (
            <span
              role="status"
              className="inline-flex items-center gap-1 text-xs text-slate-ink"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-canopy" aria-hidden={true} />
              <span>Simulando...</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-3 py-1 text-xs font-medium text-[#92400E] whitespace-nowrap">
            <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            <span>Escenario hipotético</span>
          </span>
        </div>
      </div>

      {/* Selector de descuento candidato + slider */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label
            htmlFor="discount-range-slider"
            className="text-xs font-semibold uppercase tracking-[0.6px] text-slate-ink"
          >
            Descuento candidato
          </label>
          <span className="text-sm font-bold text-canopy tabular-nums">
            {discountPct === 0 ? "Base 0%" : `${discountPct}%`}
          </span>
        </div>

        <input
          id="discount-range-slider"
          type="range"
          min={0}
          max={DISCOUNT_OPTIONS.length - 1}
          step={1}
          value={sliderIndex >= 0 ? sliderIndex : 0}
          aria-valuetext={discountPct === 0 ? "Base 0%" : `${discountPct}% de descuento`}
          onChange={(e) => {
            const next = DISCOUNT_OPTIONS[Number(e.target.value)] ?? 0;
            onDiscountChange(next);
          }}
          className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-surface-container accent-canopy"
        />

        <div
          role="radiogroup"
          aria-label="Seleccionar nivel de descuento"
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        >
          {DISCOUNT_OPTIONS.map((opt) => {
            const active = discountPct === opt;
            const isRecommended =
              recommendedDiscountPct !== null && recommendedDiscountPct === opt && opt > 0;
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onDiscountChange(opt)}
                className={cn(
                  "flex flex-col items-center justify-center rounded-md border px-3 py-2 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-canopy",
                  active
                    ? "border-canopy bg-canopy text-on-canopy"
                    : "border-pale-sage bg-surface-low text-bark hover:bg-surface-container"
                )}
              >
                <span className="tabular-nums">
                  {opt === 0 ? "Base 0%" : `${opt}%`}
                </span>
                {isRecommended && (
                  <span
                    className={cn(
                      "mt-0.5 text-[10px] font-medium",
                      active ? "text-canopy-muted" : "text-canopy"
                    )}
                  >
                    Recomendado
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Canal y Sensibilidad hipotética */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.6px] text-slate-ink">
            Canal de difusión
          </p>
          <div
            role="tablist"
            aria-label="Seleccionar canal"
            className="grid grid-cols-2 gap-1.5 rounded-md border border-pale-sage bg-surface-low p-1"
          >
            {(["Tienda", "WhatsApp"] as const).map((opt) => {
              const active = channel === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChannelChange(opt)}
                  className={cn(
                    "rounded px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-canopy",
                    active
                      ? "bg-canopy text-on-canopy"
                      : "text-slate-ink hover:text-bark"
                  )}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.6px] text-slate-ink">
            Sensibilidad hipotética
          </p>
          <div
            role="tablist"
            aria-label="Seleccionar sensibilidad hipotética al descuento"
            className="grid grid-cols-3 gap-1.5 rounded-md border border-pale-sage bg-surface-low p-1"
          >
            {SENSITIVITY_OPTIONS.map((opt) => {
              const active = sensitivity === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSensitivityChange(opt.value)}
                  className={cn(
                    "rounded px-2 py-1.5 text-xs font-medium tabular-nums transition-colors focus:outline-none focus:ring-2 focus:ring-canopy",
                    active
                      ? "bg-canopy text-on-canopy"
                      : "text-slate-ink hover:text-bark"
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Restricción MVP de margen */}
      <div className="flex items-start gap-2 rounded-md border border-pale-sage bg-surface-low px-3.5 py-2.5 text-xs text-slate-ink">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-canopy" aria-hidden={true} />
        <span>
          <strong className="text-bark">Restricción MVP:</strong> no vender por debajo del costo unitario (
          <span className="font-semibold tabular-nums text-bark">
            {formatPenFromCents(unitCostCents)}
          </span>
          ). La respuesta al descuento es una simulación hipotética, no elasticidad calibrada.
        </span>
      </div>

      {/* Error controlado (409 / 422 / 503) */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden={true} />
          <span>{errorMessage}</span>
        </div>
      )}
    </section>
  );
}
