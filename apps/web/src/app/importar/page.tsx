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
        <h1 className="text-[28px] font-bold leading-[34px] tracking-[-0.4px] text-bark sm:text-[32px] sm:leading-[38px]">
          Importar ventas y lotes
        </h1>
        <p className="mt-1 text-sm text-slate-ink">
          Sube tus archivos CSV de stock o ventas históricas.
        </p>
      </header>

      <ImportWizard />

      <LotTable
        lots={lots}
        asOfIso={meta.as_of}
        variant="inventory"
        title="Inventario actual"
        onResetDemo={resetDemoData}
      />
    </>
  );
}
