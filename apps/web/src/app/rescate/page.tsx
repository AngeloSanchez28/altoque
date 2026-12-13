"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { LotTable } from "@/components/LotTable";
import { useInventory } from "@/lib/inventory-store";

function RescateContent() {
  const searchParams = useSearchParams();
  const selectedLotId = searchParams.get("lote");
  const { lots, meta, resetDemoData } = useInventory();

  return (
    <>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-canopy">
            Centro de rescate · Priorización FEFO
          </p>
          <h1 className="mt-1 text-[28px] font-bold leading-[34px] tracking-[-0.4px] text-bark sm:text-[32px] sm:leading-[38px]">
            Centro de rescate de lotes
          </h1>
          <p className="mt-1 text-sm text-slate-ink">
            Lotes dentro de la ventana D+1 a D+3 ordenados por pérdida esperada y días para vencer.
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md border border-pale-sage bg-sheet-white px-3.5 py-2 text-xs font-medium text-bark hover:bg-surface-low"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
          <span>Volver a Inicio</span>
        </Link>
      </header>

      {selectedLotId && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-pale-sage bg-soft-canopy p-4 text-sm text-canopy"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <div>
            <p className="font-semibold">
              Lote seleccionado: <span className="font-mono">{selectedLotId}</span>
            </p>
            <p className="mt-0.5 text-slate-ink">
              El gráfico de pronóstico real (SageMaker), el Simulador What-If (0%/10%/20%/30%) y la tarjeta del Copiloto (Bedrock) se integrarán en las siguientes historias (AT-10 y AT-14).
            </p>
          </div>
        </div>
      )}

      <LotTable
        lots={lots}
        asOfIso={meta.as_of}
        variant="triage"
        title="Cola priorizada de rescate FEFO"
        subtitle="Selecciona un lote en riesgo alto o medio para preparar su intervención"
        onResetDemo={resetDemoData}
      />
    </>
  );
}

export default function RescatePage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4" aria-busy="true">
          <div className="h-10 w-64 animate-pulse rounded bg-surface-container" />
          <div className="h-64 w-full animate-pulse rounded-lg bg-surface-container" />
        </div>
      }
    >
      <RescateContent />
    </Suspense>
  );
}
