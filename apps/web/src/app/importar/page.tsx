"use client";

import React from "react";
import { ImportWizard } from "@/components/ImportWizard";
import { LotTable } from "@/components/LotTable";
import { useInventory } from "@/lib/inventory-store";

export default function ImportarPage() {
  const { lots, meta, resetDemoData } = useInventory();

  return (
    <>
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-canopy">
          Ingesta de datos · CSV
        </p>
        <h1 className="mt-1 text-[28px] font-bold leading-[34px] tracking-[-0.4px] text-bark sm:text-[32px] sm:leading-[38px]">
          Importar ventas y lotes
        </h1>
        <p className="mt-1 text-sm text-slate-ink">
          Sube tus archivos CSV de stock o ventas históricas. Detectamos columnas faltantes, fechas inválidas y lotes duplicados antes de guardar.
        </p>
      </header>

      <ImportWizard />

      <LotTable
        lots={lots}
        asOfIso={meta.as_of}
        variant="inventory"
        title="Inventario actual (/inventario)"
        subtitle="Maestro de lotes activos en tienda con estado sanitario y clasificación de riesgo FEFO"
        onResetDemo={resetDemoData}
      />
    </>
  );
}
