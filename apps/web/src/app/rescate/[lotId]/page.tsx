"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Ban, CheckCircle2, Clock, RefreshCw } from "lucide-react";
import { ComparisonPanel } from "@/components/ComparisonPanel";
import { CopilotCard } from "@/components/CopilotCard";
import { ForecastChart } from "@/components/ForecastChart";
import { RiskBadge } from "@/components/RiskBadge";
import {
  ScenarioSlider,
  type PromoChannelLabel,
} from "@/components/ScenarioSlider";
import { ServiceUnavailableBanner } from "@/components/ServiceUnavailableBanner";
import {
  ApiClientError,
  postRecommendation,
  postScenario,
} from "@/lib/api";
import {
  classifyLotRiskLevel,
  daysBetweenIsoDates,
  formatExpiryCountdown,
  formatIsoDateEs,
  formatPenFromCents,
} from "@/lib/format";
import { useInventory } from "@/lib/inventory-store";
import {
  computeDemoRecommendation,
  computeDemoScenario,
} from "@/lib/whatif-demo";
import type {
  DemandSensitivity,
  DiscountPct,
  InterventionResponse,
  RecommendationResponse,
  ScenarioResponse,
} from "@/types/api";

export default function LotDetailPage() {
  const params = useParams<{ lotId: string }>();
  const lotId = decodeURIComponent(params.lotId ?? "");

  const {
    lots,
    meta,
    forecast,
    isLiveApi,
    isLoadingLots,
    isRecalculating,
    apiError,
    runForecast,
    retryLots,
  } = useInventory();

  const lot = lots.find(
    (item) => item.lot_id.toUpperCase() === lotId.toUpperCase()
  );

  const [discountPct, setDiscountPct] = useState<DiscountPct>(20);
  const [channel, setChannel] = useState<PromoChannelLabel>("Tienda");
  const [sensitivity, setSensitivity] = useState<DemandSensitivity>(1.0);

  const [liveRecommendation, setLiveRecommendation] =
    useState<RecommendationResponse | null>(null);
  const [liveScenario, setLiveScenario] = useState<ScenarioResponse | null>(
    null
  );
  const [isSimulating, setIsSimulating] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [approvedDecision, setApprovedDecision] =
    useState<InterventionResponse | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const forecastId =
    forecast?.forecast_id ?? lot?.risk?.forecast_id ?? "FCST-DEMO-20261212";

  const riskLevel = lot ? classifyLotRiskLevel(lot, meta.as_of) : "low";
  const isExpiredOrUnfit = riskLevel === "expired" || riskLevel === "unfit";
  const isOutsideHorizon = riskLevel === "outside_horizon";
  const canSimulate = Boolean(lot) && !isExpiredOrUnfit && !isOutsideHorizon;

  // Respaldo determinístico local (para modo fixtures y estado inicial sin parpadeos)
  const fallbackRecommendation = useMemo(() => {
    if (!lot) return null;
    return computeDemoRecommendation({
      lot,
      forecastId,
      demandSensitivity: sensitivity,
    });
  }, [lot, forecastId, sensitivity]);

  const fallbackScenario = useMemo(() => {
    if (!lot) return null;
    return computeDemoScenario({
      lot,
      forecastId,
      discountPct,
      demandSensitivity: sensitivity,
    });
  }, [lot, forecastId, discountPct, sensitivity]);

  // Debounce de 350 ms + AbortController contra POST /v1/recommendations y POST /v1/scenarios en modo API real
  useEffect(() => {
    if (!isLiveApi || !lot || !canSimulate) {
      setLiveRecommendation(null);
      setLiveScenario(null);
      setSimError(null);
      setIsSimulating(false);
      return;
    }

    setIsSimulating(true);
    setSimError(null);

    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      void Promise.all([
        postRecommendation(
          {
            lotId: lot.lot_id,
            forecastId,
            demandSensitivity: sensitivity,
          },
          controller.signal
        ),
        postScenario(
          {
            lotId: lot.lot_id,
            forecastId,
            discountPct,
            demandSensitivity: sensitivity,
          },
          controller.signal
        ),
      ])
        .then(([recRes, scenRes]) => {
          if (controller.signal.aborted) return;
          setLiveRecommendation(recRes);
          setLiveScenario(scenRes);
          setSimError(null);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          if (err instanceof ApiClientError) {
            if (err.isConflict) {
              setSimError(
                `Conflicto de estado (409): ${err.message} Actualiza el pronóstico si el lote cambió.`
              );
            } else if (err.isValidationError) {
              setSimError(
                `Regla de validación (422): ${err.message}`
              );
            } else {
              setSimError(err.message);
            }
          } else {
            setSimError(
              "No se pudo simular el escenario con la API en este momento."
            );
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsSimulating(false);
          }
        });
    }, 350);

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [isLiveApi, lot, canSimulate, forecastId, discountPct, sensitivity]);

  if (isLoadingLots) {
    return (
      <div
        className="space-y-4"
        aria-busy="true"
        aria-label="Cargando detalle de lote"
      >
        <div className="h-8 w-56 animate-pulse rounded bg-surface-container" />
        <div className="h-72 w-full animate-pulse rounded-lg bg-surface-container" />
      </div>
    );
  }

  if (!lot) {
    return (
      <div className="rounded-lg border border-pale-sage bg-sheet-white p-8 text-center space-y-3">
        <h1 className="text-xl font-bold text-bark">Lote no encontrado</h1>
        <p className="text-sm text-slate-ink">
          No encontramos el lote <code className="font-mono">{lotId}</code> en el inventario actual.
        </p>
        <Link
          href="/rescate"
          className="inline-flex items-center gap-1.5 rounded-md bg-canopy px-4 py-2 text-sm font-medium text-on-canopy hover:bg-canopy-hover"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden={true} />
          <span>Volver al Centro de rescate</span>
        </Link>
      </div>
    );
  }

  const daysToExpire = daysBetweenIsoDates(meta.as_of, lot.expires_at);
  const skuForecast =
    forecast?.forecasts.find(
      (sf) => sf.sku.toUpperCase() === lot.sku.toUpperCase()
    ) ?? null;

  const activeRecommendation = liveRecommendation ?? fallbackRecommendation!;
  const activeScenario = liveScenario ?? fallbackScenario!;

  const recommendedScenarioObj = activeRecommendation.scenarios.find(
    (s) => s.scenario_id === activeRecommendation.recommended_scenario_id
  );
  const recommendedDiscountPct =
    activeRecommendation.recommended_action === "discount"
      ? (recommendedScenarioObj?.discount_pct ?? null)
      : 0;

  return (
    <>
      {/* Breadcrumb y cabecera */}
      <header className="space-y-3">
        <Link
          href="/rescate"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-canopy hover:text-canopy-hover focus:outline-none focus:ring-2 focus:ring-canopy rounded"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
          <span>Centro de rescate / {lot.lot_id}</span>
        </Link>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[26px] font-bold leading-[32px] tracking-[-0.4px] text-bark sm:text-[30px] sm:leading-[36px]">
                {lot.name} — {lot.lot_id}
              </h1>
              <RiskBadge level={riskLevel} />
              {approvedDecision && (
                <span className="inline-flex items-center gap-1 rounded-full border border-canopy bg-soft-canopy px-2.5 py-0.5 text-xs font-semibold text-canopy">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden={true} />
                  <span>Decisión aprobada</span>
                </span>
              )}
            </div>

            <dl className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-ink tabular-nums">
              <div>
                <dt className="inline text-muted-slate">SKU: </dt>
                <dd className="inline font-mono font-medium text-bark">
                  {lot.sku}
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-slate">Stock: </dt>
                <dd className="inline font-semibold text-bark">
                  {lot.quantity} uds
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-slate">Vence: </dt>
                <dd className="inline font-medium text-bark">
                  {formatIsoDateEs(lot.expires_at)} ({formatExpiryCountdown(daysToExpire)})
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-slate">Costo: </dt>
                <dd className="inline font-medium text-bark">
                  {formatPenFromCents(lot.unit_cost_cents)}
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-slate">Precio actual: </dt>
                <dd className="inline font-semibold text-bark">
                  {formatPenFromCents(lot.unit_price_cents)}
                </dd>
              </div>
              <div>
                <dt className="inline text-muted-slate">Modelo: </dt>
                <dd className="inline font-medium text-bark">
                  {forecast?.model_version ?? meta.model_version}
                </dd>
              </div>
            </dl>
          </div>

          <button
            type="button"
            onClick={() => void runForecast()}
            disabled={isRecalculating}
            className="inline-flex shrink-0 items-center gap-2 self-start rounded-md border border-pale-sage bg-sheet-white px-3.5 py-2 text-xs font-medium text-bark hover:border-canopy hover:bg-soft-canopy disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-canopy"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-canopy ${isRecalculating ? "animate-spin" : ""}`}
              aria-hidden={true}
            />
            <span>
              {isRecalculating ? "Recalculando..." : "Actualizar pronóstico"}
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

      {/* Estado bloqueado para lotes vencidos o no aptos */}
      {isExpiredOrUnfit && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-[#FCA5A5] bg-[#FEE2E2] p-4 text-sm text-[#991B1B]"
        >
          <Ban className="mt-0.5 h-5 w-5 shrink-0" aria-hidden={true} />
          <div>
            <p className="font-semibold">Lote vencido / No apto para promoción</p>
            <p className="mt-0.5 text-[13px]">
              Por seguridad sanitaria, el simulador de descuentos y el copiloto promocional están bloqueados para este lote. Retíralo de exhibición y registra la merma.
            </p>
          </div>
        </div>
      )}

      {/* Aviso fuera de horizonte */}
      {isOutsideHorizon && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-[#CBD5E1] bg-[#F1F5F9] p-4 text-sm text-[#334155]"
        >
          <Clock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden={true} />
          <div>
            <p className="font-semibold">Lote fuera de horizonte (mayor a D+3)</p>
            <p className="mt-0.5 text-[13px]">
              Este lote vence el {formatIsoDateEs(lot.expires_at)}. AlToque evalúa únicamente la ventana D+1 a D+3 sin extrapolar demanda ni habilitar descuentos promocionales.
            </p>
          </div>
        </div>
      )}

      {/* Grid principal 7 + 5 (fiel a Stitch Pantalla 3) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 space-y-6">
          <ForecastChart
            lot={lot}
            skuForecast={skuForecast}
            asOfIso={forecast?.as_of ?? meta.as_of}
            modelVersion={forecast?.model_version ?? meta.model_version}
          />

          {canSimulate && (
            <>
              <ScenarioSlider
                discountPct={discountPct}
                recommendedDiscountPct={recommendedDiscountPct}
                channel={channel}
                sensitivity={sensitivity}
                unitCostCents={lot.unit_cost_cents}
                isSimulating={isSimulating}
                errorMessage={simError}
                onDiscountChange={setDiscountPct}
                onChannelChange={setChannel}
                onSensitivityChange={setSensitivity}
              />

              <ComparisonPanel
                unitCostCents={lot.unit_cost_cents}
                unitPriceCents={lot.unit_price_cents}
                activeScenario={activeScenario}
                recommendation={activeRecommendation}
                onSelectDiscount={setDiscountPct}
              />
            </>
          )}
        </div>

        <aside className="lg:col-span-5 space-y-6">
          {canSimulate ? (
            <CopilotCard
              lot={lot}
              scenario={activeScenario}
              channel={channel}
              isLiveApi={isLiveApi}
              modelVersion={forecast?.model_version ?? meta.model_version}
              onDecisionApproved={setApprovedDecision}
            />
          ) : (
            <section className="rounded-lg border border-pale-sage bg-sheet-white p-5 space-y-2">
              <h2 className="text-base font-semibold text-bark">
                Acciones comerciales no disponibles
              </h2>
              <p className="text-xs leading-5 text-slate-ink">
                {isExpiredOrUnfit
                  ? "Este lote está vencido o no apto para la venta. No se pueden generar promociones ni registrar intervenciones comerciales."
                  : "Este lote se encuentra fuera del horizonte operativo D+1–D+3. No requiere intervención promocional hoy."}
              </p>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
