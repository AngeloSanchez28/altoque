"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiClientError,
  DEFAULT_BUSINESS_ID,
  DEMO_AS_OF_ISO,
  fetchLots,
  getLimaTodayIso,
  isLiveApiEnabled,
  postForecast,
  postImportCsv,
} from "./api";
import { MOCK_FIXTURES, computeKpiSummary } from "./fixtures";
import { formatIsoDateEs } from "./format";
import type {
  DemoMeta,
  ForecastResponse,
  ImportResponse,
  KpiSummary,
  Lot,
} from "@/types/api";

export interface ImportSubmissionParams {
  importType: "products_lots" | "sales";
  csvContent: string;
  filename: string;
  demoNewLots: Lot[];
  validCount: number;
  errorCount: number;
  duplicateCount: number;
}

export interface ImportSummaryResult {
  filename: string;
  accepted: number;
  rejected: number;
  duplicates: number;
  importType: "products_lots" | "sales";
  fromApi: boolean;
}

interface InventoryContextValue {
  lots: Lot[];
  meta: DemoMeta;
  kpiSummary: KpiSummary;
  forecast: ForecastResponse | null;
  isLiveApi: boolean;
  isLoadingLots: boolean;
  isRecalculating: boolean;
  isImporting: boolean;
  apiError: ApiClientError | null;
  lastForecastNotice: string | null;
  lastImportInfo: ImportSummaryResult | null;
  submitImport: (params: ImportSubmissionParams) => Promise<ImportSummaryResult>;
  runForecast: () => Promise<void>;
  retryLots: () => void;
  clearLots: () => void;
  resetDemoData: () => void;
}

const InventoryContext = createContext<InventoryContextValue | null>(null);

export function InventoryProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const liveApi = isLiveApiEnabled();
  const activeAsOf = liveApi ? getLimaTodayIso() : DEMO_AS_OF_ISO;

  // Estado local solo para modo fixtures (cuando no hay NEXT_PUBLIC_API_URL)
  const [demoLots, setDemoLots] = useState<Lot[]>(MOCK_FIXTURES.lots.lots);
  const [demoForecast, setDemoForecast] = useState<ForecastResponse>(
    MOCK_FIXTURES.forecast
  );
  const [demoRecalculating, setDemoRecalculating] = useState(false);

  const [lastForecastNotice, setLastForecastNotice] = useState<string | null>(
    null
  );
  const [lastImportInfo, setLastImportInfo] =
    useState<ImportSummaryResult | null>(null);
  const [forecastError, setForecastError] = useState<ApiClientError | null>(
    null
  );

  // Limpiar el aviso de pronóstico al navegar entre páginas
  useEffect(() => {
    setLastForecastNotice(null);
  }, [pathname]);

  // Ocultar automáticamente el aviso de pronóstico tras 4 segundos
  useEffect(() => {
    if (!lastForecastNotice) return;
    const timer = window.setTimeout(() => setLastForecastNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [lastForecastNotice]);

  // Query real de lotes (GET /v1/lots) con TanStack Query
  const lotsQuery = useQuery({
    queryKey: ["lots", DEFAULT_BUSINESS_ID, activeAsOf],
    queryFn: ({ signal }) =>
      fetchLots(
        { businessId: DEFAULT_BUSINESS_ID, asOf: activeAsOf },
        signal
      ),
    enabled: liveApi,
  });

  // Caché del último pronóstico real (POST /v1/forecasts)
  const cachedForecastQuery = useQuery<ForecastResponse | null>({
    queryKey: ["forecast", DEFAULT_BUSINESS_ID, activeAsOf],
    queryFn: async () => null,
    enabled: false,
    initialData: null,
  });

  // Mutación POST /v1/forecasts
  const forecastMutation = useMutation({
    mutationFn: () =>
      postForecast({
        businessId: DEFAULT_BUSINESS_ID,
        asOf: activeAsOf,
      }),
    onMutate: () => {
      setForecastError(null);
      setLastForecastNotice(null);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(
        ["forecast", DEFAULT_BUSINESS_ID, activeAsOf],
        data
      );
      void queryClient.invalidateQueries({ queryKey: ["lots"] });
      setLastForecastNotice("Pronóstico actualizado.");
    },
    onError: (err) => {
      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError({
              status: 503,
              code: "FORECAST_ERROR",
              message: "No se pudo ejecutar el pronóstico en este momento.",
            });
      setForecastError(apiErr);
    },
  });

  // Mutación POST /v1/imports con invalidación de caché de lotes y pronósticos
  const importMutation = useMutation({
    mutationFn: (params: ImportSubmissionParams) =>
      postImportCsv({
        businessId: DEFAULT_BUSINESS_ID,
        importType: params.importType,
        csvContent: params.csvContent,
        filename: params.filename,
        isSimulated: false,
        asOf: activeAsOf,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["lots"] });
      await queryClient.invalidateQueries({ queryKey: ["forecast"] });
    },
  });

  const activeForecast: ForecastResponse | null = liveApi
    ? cachedForecastQuery.data ?? null
    : demoForecast;

  // Fusiona los riesgos del último pronóstico en caché con la lista de lotes
  const lots: Lot[] = useMemo(() => {
    const baseLots = liveApi ? (lotsQuery.data?.lots ?? []) : demoLots;
    if (!activeForecast) return baseLots;

    const riskByLotId = new Map(
      activeForecast.lot_risks.map((r) => [r.lot_id, r])
    );

    return baseLots.map((lot) => {
      const matched = riskByLotId.get(lot.lot_id);
      if (!matched) return lot;
      return {
        ...lot,
        analysis_status: matched.analysis_status,
        risk: {
          forecast_id: activeForecast.forecast_id,
          units_at_risk: matched.units_at_risk,
          expected_sold_base: matched.expected_sold_base,
          estimated_loss_cents: matched.estimated_loss_cents ?? 0,
          analysis_status: matched.analysis_status,
        },
      };
    });
  }, [liveApi, lotsQuery.data?.lots, demoLots, activeForecast]);

  const meta: DemoMeta = useMemo(() => {
    if (!liveApi) return MOCK_FIXTURES.meta;
    return {
      is_simulated: false,
      badge_label: "API conectada",
      business_id: DEFAULT_BUSINESS_ID,
      business_name: "AlToque (PEN)",
      as_of: activeForecast?.as_of ?? activeAsOf,
      as_of_display: `${formatIsoDateEs(activeForecast?.as_of ?? activeAsOf)} (Lima)`,
      timezone: "America/Lima",
      currency: "PEN",
      model_version: activeForecast?.model_version ?? "Pendiente de pronóstico",
    };
  }, [liveApi, activeForecast, activeAsOf]);

  const kpiSummary = useMemo(
    () => computeKpiSummary(lots, meta.as_of),
    [lots, meta.as_of]
  );

  const submitImport = async (
    params: ImportSubmissionParams
  ): Promise<ImportSummaryResult> => {
    if (liveApi) {
      const res: ImportResponse = await importMutation.mutateAsync(params);
      const summary: ImportSummaryResult = {
        filename: params.filename,
        accepted: res.accepted,
        rejected: res.rejected,
        duplicates: res.duplicates_skipped,
        importType: res.import_type,
        fromApi: true,
      };
      setLastImportInfo(summary);
      return summary;
    }

    // Modo fixtures
    if (params.importType === "products_lots") {
      setDemoLots((prev) => {
        const existingIds = new Set(prev.map((l) => l.lot_id.toUpperCase()));
        const filteredNew = params.demoNewLots.filter(
          (l) => !existingIds.has(l.lot_id.toUpperCase())
        );
        return [...filteredNew, ...prev];
      });
    }
    const summary: ImportSummaryResult = {
      filename: params.filename,
      accepted: params.validCount,
      rejected: params.errorCount,
      duplicates: params.duplicateCount,
      importType: params.importType,
      fromApi: false,
    };
    setLastImportInfo(summary);
    return summary;
  };

  const runForecast = async () => {
    if (liveApi) {
      await forecastMutation.mutateAsync();
      return;
    }

    setDemoRecalculating(true);
    setLastForecastNotice(null);
    await new Promise((resolve) => window.setTimeout(resolve, 450));
    setDemoForecast(MOCK_FIXTURES.forecast);
    setDemoRecalculating(false);
    setLastForecastNotice("Pronóstico actualizado.");
  };

  const retryLots = () => {
    setForecastError(null);
    if (liveApi) {
      void lotsQuery.refetch();
    }
  };

  const clearLots = () => {
    if (!liveApi) {
      setDemoLots([]);
      setLastForecastNotice(null);
    }
  };

  const resetDemoData = () => {
    if (!liveApi) {
      setDemoLots(MOCK_FIXTURES.lots.lots);
      setDemoForecast(MOCK_FIXTURES.forecast);
      setLastImportInfo(null);
      setLastForecastNotice(null);
    } else {
      void lotsQuery.refetch();
    }
  };

  const lotsApiError =
    lotsQuery.error instanceof ApiClientError ? lotsQuery.error : null;
  const apiError = forecastError ?? lotsApiError;

  return (
    <InventoryContext.Provider
      value={{
        lots,
        meta,
        kpiSummary,
        forecast: activeForecast,
        isLiveApi: liveApi,
        isLoadingLots: liveApi && lotsQuery.isLoading,
        isRecalculating: liveApi
          ? forecastMutation.isPending
          : demoRecalculating,
        isImporting: importMutation.isPending,
        apiError,
        lastForecastNotice,
        lastImportInfo,
        submitImport,
        runForecast,
        retryLots,
        clearLots,
        resetDemoData,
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
