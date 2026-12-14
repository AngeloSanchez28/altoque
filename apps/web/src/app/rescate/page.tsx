"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw, Sparkles } from "lucide-react";
import { LotTable } from "@/components/LotTable";
import { ServiceUnavailableBanner } from "@/components/ServiceUnavailableBanner";
import { useInventory } from "@/lib/inventory-store";

export default function RescatePage() {
  const {
    lots,
    meta,
    isLoadingLots,
    isRecalculating,
    apiError,
    lastForecastNotice,
    runForecast,
    retryLots,
    resetDemoData,
  } = useInventory();

  return (
    <>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-bold leading-[34px] tracking-[-0.4px] text-bark sm:text-[32px] sm:leading-[38px]">
            Centro de rescate de lotes
          </h1>
          <p className="mt-1 text-sm text-slate-ink">
            Abre cualquier lote en riesgo para revisar sus ventas esperadas en los próximos 3 días frente a tu stock actual.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-pale-sage bg-sheet-white px-3.5 py-2 text-xs font-medium text-bark hover:bg-surface-low"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
            <span>Volver a Inicio</span>
          </Link>
          <button
            type="button"
            onClick={() => void runForecast()}
            disabled={isRecalculating}
            className="inline-flex items-center gap-2 rounded-md bg-canopy px-4 py-2 text-xs font-medium text-on-canopy hover:bg-canopy-hover disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-canopy focus:ring-offset-2"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRecalculating ? "animate-spin" : ""}`}
              aria-hidden={true}
            />
            <span>
              {isRecalculating ? "Calculando..." : "Ejecutar pronóstico"}
            </span>
          </button>
        </div>
      </header>

      <ServiceUnavailableBanner
        error={apiError}
        onRetry={() => {
          retryLots();
          void runForecast();
        }}
        isRetrying={isRecalculating}
      />

      {lastForecastNotice && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-md border border-pale-sage bg-soft-canopy px-4 py-3 text-sm text-canopy"
        >
          <Sparkles className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{lastForecastNotice}</span>
        </div>
      )}

      <LotTable
        lots={lots}
        asOfIso={meta.as_of}
        variant="triage"
        title="Lotes priorizados para rescate"
        isLoading={isLoadingLots || isRecalculating}
        onResetDemo={resetDemoData}
      />
    </>
  );
}
