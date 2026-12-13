"use client";

import React, { createContext, useContext, useMemo, useState } from "react";
import { MOCK_FIXTURES, computeKpiSummary } from "./fixtures";
import type { DemoMeta, KpiSummary, Lot } from "@/types/api";

interface ImportBannerInfo {
  filename: string;
  accepted: number;
  rejected: number;
  duplicates: number;
  importType: "products_lots" | "sales";
}

interface InventoryContextValue {
  lots: Lot[];
  meta: DemoMeta;
  kpiSummary: KpiSummary;
  isRecalculating: boolean;
  lastForecastNotice: string | null;
  lastImportInfo: ImportBannerInfo | null;
  addImportedLots: (newLots: Lot[], info: ImportBannerInfo) => void;
  recordSalesImport: (info: ImportBannerInfo) => void;
  clearLots: () => void;
  resetDemoData: () => void;
  runDemoForecast: () => void;
}

const InventoryContext = createContext<InventoryContextValue | null>(null);

export function InventoryProvider({ children }: { children: React.ReactNode }) {
  const [lots, setLots] = useState<Lot[]>(MOCK_FIXTURES.lots.lots);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [lastForecastNotice, setLastForecastNotice] = useState<string | null>(null);
  const [lastImportInfo, setLastImportInfo] = useState<ImportBannerInfo | null>(null);

  const meta = MOCK_FIXTURES.meta;

  const kpiSummary = useMemo(
    () => computeKpiSummary(lots, meta.as_of),
    [lots, meta.as_of]
  );

  const addImportedLots = (newLots: Lot[], info: ImportBannerInfo) => {
    setLots((prev) => {
      const existingIds = new Set(prev.map((l) => l.lot_id.toUpperCase()));
      const filteredNew = newLots.filter(
        (l) => !existingIds.has(l.lot_id.toUpperCase())
      );
      return [...filteredNew, ...prev];
    });
    setLastImportInfo(info);
  };

  const recordSalesImport = (info: ImportBannerInfo) => {
    setLastImportInfo(info);
  };

  const clearLots = () => {
    setLots([]);
    setLastForecastNotice(null);
  };

  const resetDemoData = () => {
    setLots(MOCK_FIXTURES.lots.lots);
    setLastImportInfo(null);
    setLastForecastNotice(null);
  };

  const runDemoForecast = () => {
    setIsRecalculating(true);
    setLastForecastNotice(null);
    window.setTimeout(() => {
      setIsRecalculating(false);
      setLastForecastNotice(
        `Pronóstico demo actualizado (${meta.model_version} · corte ${meta.as_of_display}).`
      );
    }, 450);
  };

  return (
    <InventoryContext.Provider
      value={{
        lots,
        meta,
        kpiSummary,
        isRecalculating,
        lastForecastNotice,
        lastImportInfo,
        addImportedLots,
        recordSalesImport,
        clearLots,
        resetDemoData,
        runDemoForecast,
      }}
    >
      {children}
    </InventoryContext.Provider>
  );
}

export function useInventory() {
  const ctx = useContext(InventoryContext);
  if (!ctx) {
    throw new Error("useInventory debe usarse dentro de InventoryProvider");
  }
  return ctx;
}
