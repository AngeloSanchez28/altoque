"use client";

import React from "react";
import Link from "next/link";
import { FileSpreadsheet, RefreshCw, Sparkles } from "lucide-react";
import { KPIStat } from "@/components/KPIStat";
import { LotTable } from "@/components/LotTable";
import { ServiceUnavailableBanner } from "@/components/ServiceUnavailableBanner";
import { formatPenFromCents } from "@/lib/format";
import { useInventory } from "@/lib/inventory-store";

export default function HomePage() {
  const {
    lots,
    meta,
    kpiSummary,
    isLoadingLots,
    isRecalculating,
    apiError,
    lastForecastNotice,
    runForecast,
    retryLots,
    resetDemoData,
  } = useInventory();

  const isBusy = isLoadingLots || isRecalculating;

  return (
    <>
      {/* Encabezado */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-canopy">
            Centro de rescate · Horizonte D+1 a D+3
          </p>
          <h1 className="mt-1 text-[28px] font-bold leading-[34px] tracking-[-0.4px] text-bark sm:text-[32px] sm:leading-[38px]">
            Inventario prioritario por vencer
          </h1>
          <p className="mt-1 text-sm text-slate-ink">
            Acciones urgentes calculadas en orden FEFO para los próximos 3 días ({meta.timezone}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/importar"
            className="inline-flex items-center gap-2 rounded-md border border-pale-sage bg-sheet-white px-4 py-2.5 text-sm font-medium text-bark hover:border-canopy hover:bg-soft-canopy focus:outline-none focus:ring-2 focus:ring-canopy"
          >
            <FileSpreadsheet className="h-4 w-4 text-canopy" aria-hidden={true} />
            <span>Importar CSV</span>
          </Link>
          <button
            type="button"
            onClick={() => void runForecast()}
            disabled={isRecalculating}
            className="inline-flex items-center gap-2 rounded-md bg-canopy px-4 py-2.5 text-sm font-medium text-on-canopy hover:bg-canopy-hover disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-canopy focus:ring-offset-2"
          >
            <RefreshCw
              className={`h-4 w-4 ${isRecalculating ? "animate-spin" : ""}`}
              aria-hidden={true}
            />
            <span>
              {isRecalculating ? "Calculando pronóstico..." : "Ejecutar pronóstico"}
            </span>
          </button>
        </div>
      </header>

      {/* Banner 503 / Error API */}
      <ServiceUnavailableBanner
        error={apiError}
        onRetry={() => {
          retryLots();
          void runForecast();
        }}
        isRetrying={isRecalculating}
      />

      {/* Aviso tras ejecutar pronóstico */}
      {lastForecastNotice && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-md border border-pale-sage bg-soft-canopy px-4 py-3 text-sm text-canopy"
        >
          <Sparkles className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{lastForecastNotice}</span>
        </div>
      )}

      {/* Fila de KPIs */}
      <section
        aria-label="Resumen de riesgo y recuperación"
        className="grid grid-cols-1 gap-4 md:grid-cols-3"
      >
        <KPIStat
          eyebrow="Capital en riesgo (3 días)"
          value={formatPenFromCents(kpiSummary.capital_at_risk_cents)}
          subtitle={`${kpiSummary.critical_lots_count} lotes críticos dentro del horizonte`}
          accent="danger"
          isLoading={isBusy}
        />
        <KPIStat
          eyebrow="Recuperación estimada"
          value={formatPenFromCents(kpiSummary.estimated_recovery_cents)}
          subtitle="Escenarios hipotéticos factibles (sin vender bajo costo)"
          accent="canopy"
          isLoading={isBusy}
        />
        <KPIStat
          eyebrow="Lotes críticos hoy"
          value={`${kpiSummary.critical_lots_count} lotes`}
          subtitle={`${kpiSummary.units_at_risk_fefo} unidades en riesgo FEFO`}
          isLoading={isBusy}
        />
      </section>

      {/* Tabla priorizada FEFO */}
      <LotTable
        lots={lots}
        asOfIso={meta.as_of}
        variant="triage"
        title="Lotes ordenados por pérdida esperada y urgencia"
        subtitle="Priorización FEFO calculada sobre demanda diaria esperada en tienda"
        isLoading={isBusy}
        onResetDemo={resetDemoData}
      />
    </>
  );
}
