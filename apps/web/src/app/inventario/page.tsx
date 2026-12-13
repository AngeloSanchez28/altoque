"use client";

import React from "react";
import Link from "next/link";
import { FileSpreadsheet, RotateCcw, Trash2 } from "lucide-react";
import { LotTable } from "@/components/LotTable";
import { ServiceUnavailableBanner } from "@/components/ServiceUnavailableBanner";
import { useInventory } from "@/lib/inventory-store";

export default function InventarioPage() {
  const {
    lots,
    meta,
    isLiveApi,
    isLoadingLots,
    isRecalculating,
    apiError,
    retryLots,
    clearLots,
    resetDemoData,
  } = useInventory();

  return (
    <>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-canopy">
            Maestro de lotes · {meta.timezone}
          </p>
          <h1 className="mt-1 text-[28px] font-bold leading-[34px] tracking-[-0.4px] text-bark sm:text-[32px] sm:leading-[38px]">
            Inventario actual
          </h1>
          <p className="mt-1 text-sm text-slate-ink">
            Control de stock perecible, costos y precios en PEN (céntimos enteros) y estado sanitario.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isLiveApi &&
            (lots.length > 0 ? (
              <button
                type="button"
                onClick={clearLots}
                className="inline-flex items-center gap-1.5 rounded-md border border-pale-sage bg-sheet-white px-3 py-2 text-xs font-medium text-slate-ink hover:bg-surface-container hover:text-bark focus:outline-none focus:ring-2 focus:ring-canopy"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                <span>Simular vacío</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={resetDemoData}
                className="inline-flex items-center gap-1.5 rounded-md border border-pale-sage bg-sheet-white px-3 py-2 text-xs font-medium text-bark hover:bg-surface-container focus:outline-none focus:ring-2 focus:ring-canopy"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
                <span>Restaurar ejemplo</span>
              </button>
            ))}
          <Link
            href="/importar"
            className="inline-flex items-center gap-2 rounded-md bg-canopy px-4 py-2 text-sm font-medium text-on-canopy hover:bg-canopy-hover focus:outline-none focus:ring-2 focus:ring-canopy focus:ring-offset-2"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden={true} />
            <span>Importar CSV</span>
          </Link>
        </div>
      </header>

      <ServiceUnavailableBanner
        error={apiError}
        onRetry={retryLots}
        isRetrying={isLoadingLots}
      />

      <LotTable
        lots={lots}
        asOfIso={meta.as_of}
        variant="inventory"
        title="Inventario actual (/inventario)"
        subtitle="Maestro de lotes activos en tienda con estado sanitario y clasificación de riesgo FEFO"
        isLoading={isLoadingLots || isRecalculating}
        onResetDemo={resetDemoData}
      />
    </>
  );
}
