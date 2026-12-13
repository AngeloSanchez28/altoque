"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  Clock,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { ForecastChart } from "@/components/ForecastChart";
import { RiskBadge } from "@/components/RiskBadge";
import { ServiceUnavailableBanner } from "@/components/ServiceUnavailableBanner";
import {
  classifyLotRiskLevel,
  daysBetweenIsoDates,
  formatExpiryCountdown,
  formatIsoDateEs,
  formatPenFromCents,
} from "@/lib/format";
import { useInventory } from "@/lib/inventory-store";

export default function LotDetailPage() {
  const params = useParams<{ lotId: string }>();
  const lotId = decodeURIComponent(params.lotId ?? "");

  const {
    lots,
    meta,
    forecast,
    isLoadingLots,
    isRecalculating,
    apiError,
    runForecast,
    retryLots,
  } = useInventory();

  const lot = lots.find(
    (item) => item.lot_id.toUpperCase() === lotId.toUpperCase()
  );

  if (isLoadingLots) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Cargando detalle de lote">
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
  const riskLevel = classifyLotRiskLevel(lot, meta.as_of);
  const isExpiredOrUnfit = riskLevel === "expired" || riskLevel === "unfit";
  const isOutsideHorizon = riskLevel === "outside_horizon";

  const skuForecast =
    forecast?.forecasts.find(
      (sf) => sf.sku.toUpperCase() === lot.sku.toUpperCase()
    ) ?? null;

  const unitsAtRisk = lot.risk?.units_at_risk ?? 0;
  const expectedSoldBase = lot.risk?.expected_sold_base ?? 0;
  const estimatedLossCents =
    lot.risk?.estimated_loss_cents ?? unitsAtRisk * lot.unit_cost_cents;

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
            </div>

            <dl className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-ink tabular-nums">
              <div>
                <dt className="inline text-muted-slate">SKU: </dt>
                <dd className="inline font-mono font-medium text-bark">{lot.sku}</dd>
              </div>
              <div>
                <dt className="inline text-muted-slate">Stock: </dt>
                <dd className="inline font-semibold text-bark">{lot.quantity} uds</dd>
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
            <span>{isRecalculating ? "Recalculando..." : "Actualizar pronóstico"}</span>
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
              Por seguridad sanitaria, las promociones comerciales y recomendaciones de descuento están bloqueadas para este lote. Retíralo de exhibición y registra la merma.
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
              Este lote vence el {formatIsoDateEs(lot.expires_at)}. AlToque pronostica únicamente la ventana D+1 a D+3 sin extrapolar demanda ni sugerir descuentos prematuros.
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
        </div>

        <aside className="lg:col-span-5 space-y-6">
          {/* Resumen FEFO del lote */}
          <section
            aria-label="Resumen económico FEFO"
            className="rounded-lg border border-pale-sage bg-sheet-white p-5 space-y-4"
          >
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-canopy">
                Diagnóstico FEFO
              </p>
              <h2 className="mt-1 text-base font-semibold text-bark">
                Impacto estimado sin intervención (Base 0%)
              </h2>
            </div>

            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-md border border-pale-sage bg-surface-low p-3">
                <dt className="text-[11px] font-medium text-slate-ink">
                  Venta esperada (Base)
                </dt>
                <dd className="mt-1 text-xl font-bold tabular-nums text-bark">
                  {expectedSoldBase} uds
                </dd>
              </div>
              <div className="rounded-md border border-pale-sage bg-surface-low p-3">
                <dt className="text-[11px] font-medium text-slate-ink">
                  Unidades en riesgo
                </dt>
                <dd className="mt-1 text-xl font-bold tabular-nums text-[#B91C1C]">
                  {unitsAtRisk} uds
                </dd>
              </div>
              <div className="col-span-2 rounded-md border border-pale-sage bg-surface-low p-3">
                <dt className="text-[11px] font-medium text-slate-ink">
                  Pérdida estimada a costo unitario
                </dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums text-bark">
                  {formatPenFromCents(estimatedLossCents)}
                </dd>
              </div>
            </dl>
          </section>

          {/* Tarjeta de siguiente paso (AT-14 Simulador + Copiloto Bedrock) */}
          <section
            aria-label="Acciones comerciales y Copiloto"
            className="rounded-lg border border-pale-sage bg-sheet-white p-5 space-y-3"
          >
            <div className="flex items-center gap-2 text-canopy">
              <SlidersHorizontal className="h-4 w-4" aria-hidden={true} />
              <p className="text-[11px] font-semibold uppercase tracking-[0.7px]">
                Simulador What-If y Copiloto Bedrock
              </p>
            </div>
            {isExpiredOrUnfit ? (
              <p className="text-xs leading-5 text-[#991B1B]">
                Acciones comerciales deshabilitadas permanentemente: este lote está marcado como vencido o no apto.
              </p>
            ) : isOutsideHorizon ? (
              <p className="text-xs leading-5 text-slate-ink">
                No se habilitan descuentos para lotes fuera de la ventana D+1–D+3.
              </p>
            ) : (
              <div className="space-y-2.5 text-xs leading-5 text-slate-ink">
                <p>
                  En la siguiente historia (<strong className="text-bark">AT-14</strong>) podrás simular aquí descuentos hipotéticos de{" "}
                  <strong className="text-bark">10%, 20% y 30%</strong> (sensibilidad 0.5 / 1.0 / 1.5), ver el valor incremental en S/ y generar el copy de WhatsApp con{" "}
                  <strong className="text-bark">Amazon Bedrock</strong>.
                </p>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-pale-sage bg-soft-canopy px-3 py-1 text-[11px] font-medium text-canopy">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden={true} />
                  <span>Listo para conectar con POST /v1/scenarios y /v1/copilot</span>
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
