"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  FileSpreadsheet,
  RotateCcw,
  Search,
} from "lucide-react";
import { RiskBadge } from "./RiskBadge";
import {
  classifyLotRiskLevel,
  daysBetweenIsoDates,
  formatExpiryCountdown,
  formatIsoDateEs,
  formatPenFromCents,
  getSanitaryStatusLabel,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Lot, RiskLevel } from "@/types/api";

type TriageFilter = "all" | "high" | "medium" | "outside_horizon" | "expired";
type InventoryFilter = "all" | "fit" | "unfit" | "high" | "medium";

interface LotTableProps {
  lots: Lot[];
  asOfIso: string;
  variant: "triage" | "inventory";
  title: string;
  subtitle?: string;
  isLoading?: boolean;
  onResetDemo?: () => void;
}

const TRIAGE_TABS: { id: TriageFilter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "high", label: "Riesgo alto" },
  { id: "medium", label: "Riesgo medio" },
  { id: "outside_horizon", label: "Fuera de horizonte" },
  { id: "expired", label: "Vencido / No apto" },
];

const INVENTORY_TABS: { id: InventoryFilter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "fit", label: "Apto" },
  { id: "unfit", label: "No apto" },
  { id: "high", label: "Riesgo alto" },
  { id: "medium", label: "Riesgo medio" },
];

function getSortPriority(level: RiskLevel): number {
  switch (level) {
    case "high":
      return 0;
    case "medium":
      return 1;
    case "low":
      return 2;
    case "outside_horizon":
      return 3;
    case "expired":
    case "unfit":
      return 4;
  }
}

export function LotTable({
  lots,
  asOfIso,
  variant,
  title,
  subtitle,
  isLoading = false,
  onResetDemo,
}: LotTableProps) {
  const [query, setQuery] = useState("");
  const [triageFilter, setTriageFilter] = useState<TriageFilter>("all");
  const [inventoryFilter, setInventoryFilter] = useState<InventoryFilter>("all");

  const enrichedLots = useMemo(() => {
    return lots
      .map((lot) => {
        const daysToExpire = daysBetweenIsoDates(asOfIso, lot.expires_at);
        const riskLevel = classifyLotRiskLevel(lot, asOfIso);
        const sanitary = getSanitaryStatusLabel(lot, asOfIso);
        const unitsAtRisk = lot.risk?.units_at_risk ?? 0;
        const estimatedLossCents =
          lot.risk?.estimated_loss_cents ?? unitsAtRisk * lot.unit_cost_cents;

        return {
          lot,
          daysToExpire,
          riskLevel,
          sanitary,
          unitsAtRisk,
          estimatedLossCents,
        };
      })
      .sort((a, b) => {
        if (variant === "triage") {
          const prioDiff =
            getSortPriority(a.riskLevel) - getSortPriority(b.riskLevel);
          if (prioDiff !== 0) return prioDiff;
          if (b.estimatedLossCents !== a.estimatedLossCents) {
            return b.estimatedLossCents - a.estimatedLossCents;
          }
          return a.daysToExpire - b.daysToExpire;
        }
        return a.daysToExpire - b.daysToExpire;
      });
  }, [lots, asOfIso, variant]);

  const filteredLots = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedLots.filter((item) => {
      if (q) {
        const haystack =
          `${item.lot.sku} ${item.lot.name} ${item.lot.lot_id}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (variant === "triage") {
        if (triageFilter === "all") return true;
        if (triageFilter === "expired") {
          return item.riskLevel === "expired" || item.riskLevel === "unfit";
        }
        return item.riskLevel === triageFilter;
      }

      // inventory
      if (inventoryFilter === "all") return true;
      if (inventoryFilter === "fit") return item.sanitary.isFit;
      if (inventoryFilter === "unfit") return !item.sanitary.isFit;
      return item.riskLevel === inventoryFilter;
    });
  }, [enrichedLots, query, variant, triageFilter, inventoryFilter]);

  return (
    <section
      aria-label={title}
      className="rounded-lg border border-pale-sage bg-sheet-white"
    >
      {/* Cabecera de tabla y controles */}
      <div className="border-b border-pale-sage p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold leading-7 tracking-[-0.2px] text-bark">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[13px] text-slate-ink">{subtitle}</p>
            )}
          </div>
          <p className="text-xs font-medium text-muted-slate tabular-nums">
            Mostrando {filteredLots.length} de {lots.length} lotes
          </p>
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Buscador */}
          <div className="relative w-full lg:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-slate"
              aria-hidden={true}
            />
            <label htmlFor={`search-${variant}`} className="sr-only">
              Buscar por SKU, producto o lote
            </label>
            <input
              id={`search-${variant}`}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                variant === "triage"
                  ? "Buscar por SKU o producto..."
                  : "Buscar por SKU, producto o lote..."
              }
              className="w-full rounded-sm border border-pale-sage bg-surface-low py-2 pl-9 pr-3 text-sm text-bark placeholder:text-muted-slate focus:border-canopy focus:bg-sheet-white focus:outline-none focus:ring-2 focus:ring-canopy/20"
            />
          </div>

          {/* Filtros */}
          <div
            role="tablist"
            aria-label="Filtrar lotes por estado"
            className="flex flex-wrap items-center gap-1.5"
          >
            {variant === "triage"
              ? TRIAGE_TABS.map((tab) => {
                  const active = triageFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTriageFilter(tab.id)}
                      className={cn(
                        "rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-canopy",
                        active
                          ? "bg-canopy text-on-canopy"
                          : "border border-pale-sage bg-surface-low text-slate-ink hover:bg-surface-container hover:text-bark"
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })
              : INVENTORY_TABS.map((tab) => {
                  const active = inventoryFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setInventoryFilter(tab.id)}
                      className={cn(
                        "rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-canopy",
                        active
                          ? "bg-canopy text-on-canopy"
                          : "border border-pale-sage bg-surface-low text-slate-ink hover:bg-surface-container hover:text-bark"
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
          </div>
        </div>
      </div>

      {/* Estado de carga (skeletons) */}
      {isLoading ? (
        <div className="p-5 space-y-3" aria-busy="true" aria-label="Cargando tabla de lotes">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="h-12 w-full animate-pulse rounded-md bg-surface-container"
            />
          ))}
        </div>
      ) : lots.length === 0 ? (
        /* Estado vacío de inventario */
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-soft-canopy text-canopy">
            <FileSpreadsheet className="h-6 w-6" aria-hidden={true} />
          </div>
          <h3 className="mt-4 text-base font-semibold text-bark">
            Aún no tienes inventario, carga tu CSV de ejemplo
          </h3>
          <p className="mt-1 max-w-md text-sm text-slate-ink">
            Importa tu archivo <code className="rounded bg-surface-container px-1.5 py-0.5 text-xs">products_lots.csv</code> para calcular el riesgo de los próximos 3 días y priorizar rescates.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/importar"
              className="inline-flex items-center gap-2 rounded-md bg-canopy px-4 py-2 text-sm font-medium text-on-canopy hover:bg-canopy-hover focus:outline-none focus:ring-2 focus:ring-canopy focus:ring-offset-2"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden={true} />
              <span>Ir a Importar CSV</span>
            </Link>
            {onResetDemo && (
              <button
                type="button"
                onClick={onResetDemo}
                className="inline-flex items-center gap-2 rounded-md border border-pale-sage bg-sheet-white px-4 py-2 text-sm font-medium text-bark hover:bg-surface-low focus:outline-none focus:ring-2 focus:ring-canopy"
              >
                <RotateCcw className="h-4 w-4" aria-hidden={true} />
                <span>Restaurar datos de ejemplo</span>
              </button>
            )}
          </div>
        </div>
      ) : filteredLots.length === 0 ? (
        /* Sin coincidencias de filtro */
        <div className="px-6 py-10 text-center">
          <p className="text-sm font-medium text-bark">
            No se encontraron lotes con los filtros actuales.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setTriageFilter("all");
              setInventoryFilter("all");
            }}
            className="mt-3 text-sm font-medium text-canopy underline underline-offset-4 hover:text-canopy-hover"
          >
            Limpiar búsqueda y filtros
          </button>
        </div>
      ) : (
        /* Tabla responsiva */
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-pale-sage bg-surface-low text-[11px] font-semibold uppercase tracking-[0.5px] text-slate-ink">
                {variant === "triage" ? (
                  <>
                    <th scope="col" className="px-4 py-3">SKU y Producto</th>
                    <th scope="col" className="px-2.5 py-3">Lote</th>
                    <th scope="col" className="px-2.5 py-3 text-right">Stock</th>
                    <th scope="col" className="px-2.5 py-3">Vence en</th>
                    <th scope="col" className="px-2.5 py-3 text-right">En riesgo</th>
                    <th scope="col" className="px-2.5 py-3 text-right">Pérdida est.</th>
                    <th scope="col" className="px-2.5 py-3">Estado</th>
                    <th scope="col" className="px-4 py-3 text-right">Acción</th>
                  </>
                ) : (
                  <>
                    <th scope="col" className="px-4 py-3">SKU</th>
                    <th scope="col" className="px-2.5 py-3">Producto</th>
                    <th scope="col" className="px-2.5 py-3">Lote</th>
                    <th scope="col" className="px-2.5 py-3 text-right">Stock</th>
                    <th scope="col" className="px-2.5 py-3">Vencimiento</th>
                    <th scope="col" className="px-2.5 py-3 text-right">Costo</th>
                    <th scope="col" className="px-2.5 py-3 text-right">Precio</th>
                    <th scope="col" className="px-2.5 py-3">Sanitario</th>
                    <th scope="col" className="px-4 py-3">Riesgo</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-pale-sage/60">
              {filteredLots.map(
                ({
                  lot,
                  daysToExpire,
                  riskLevel,
                  sanitary,
                  unitsAtRisk,
                  estimatedLossCents,
                }) => {
                  const canSimulate =
                    riskLevel === "high" || riskLevel === "medium";
                  const isBlocked =
                    riskLevel === "expired" || riskLevel === "unfit";

                  if (variant === "triage") {
                    return (
                      <tr
                        key={lot.lot_id}
                        className="transition-colors duration-100 hover:bg-surface-low/80"
                      >
                        <td className="px-4 py-3">
                          <Link
                            href={`/rescate/detalle?lote=${encodeURIComponent(lot.lot_id)}`}
                            className="group focus:outline-none focus:ring-2 focus:ring-canopy rounded"
                          >
                            <p className="font-medium text-bark group-hover:text-canopy group-hover:underline">
                              {lot.name}
                            </p>
                            <p className="text-[11px] text-muted-slate">{lot.sku}</p>
                          </Link>
                        </td>
                        <td className="px-2.5 py-3 font-mono text-xs text-slate-ink whitespace-nowrap">
                          {lot.lot_id}
                        </td>
                        <td className="px-2.5 py-3 text-right tabular-nums text-bark whitespace-nowrap">
                          {lot.quantity} uds
                        </td>
                        <td className="px-2.5 py-3 text-slate-ink whitespace-nowrap">
                          {formatExpiryCountdown(daysToExpire)}
                        </td>
                        <td className="px-2.5 py-3 text-right font-medium tabular-nums text-bark whitespace-nowrap">
                          {unitsAtRisk} uds
                        </td>
                        <td className="px-2.5 py-3 text-right font-semibold tabular-nums text-bark whitespace-nowrap">
                          {formatPenFromCents(estimatedLossCents)}
                        </td>
                        <td className="px-2.5 py-3">
                          <RiskBadge level={riskLevel} />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {canSimulate ? (
                            <Link
                              href={`/rescate/detalle?lote=${encodeURIComponent(lot.lot_id)}`}
                              className="inline-flex items-center gap-1 rounded-md border border-pale-sage bg-sheet-white px-2.5 py-1.5 text-xs font-medium text-canopy hover:border-canopy hover:bg-soft-canopy focus:outline-none focus:ring-2 focus:ring-canopy"
                            >
                              <span>Simular rescate</span>
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden={true} />
                            </Link>
                          ) : isBlocked ? (
                            <button
                              type="button"
                              disabled
                              aria-disabled="true"
                              title="Lote vencido o no apto para promoción"
                              className="inline-flex cursor-not-allowed items-center gap-1 rounded-md border border-pale-sage bg-surface-container px-2.5 py-1.5 text-xs font-medium text-muted-slate"
                            >
                              <Ban className="h-3.5 w-3.5" aria-hidden={true} />
                              <span>Bloqueado</span>
                            </button>
                          ) : (
                            <span className="text-xs text-muted-slate">
                              Sin acción
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={lot.lot_id}
                      className="transition-colors duration-100 hover:bg-surface-low/80"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-medium text-bark">
                        {lot.sku}
                      </td>
                      <td className="px-2.5 py-3 font-medium text-bark">
                        {lot.name}
                      </td>
                      <td className="px-2.5 py-3 font-mono text-xs text-slate-ink whitespace-nowrap">
                        {lot.lot_id}
                      </td>
                      <td className="px-2.5 py-3 text-right tabular-nums text-bark">
                        {lot.quantity}
                      </td>
                      <td className="px-2.5 py-3 whitespace-nowrap">
                        <p className="tabular-nums text-bark">
                          {formatIsoDateEs(lot.expires_at)}
                        </p>
                        <p className="text-[11px] text-muted-slate">
                          {formatExpiryCountdown(daysToExpire)}
                        </p>
                      </td>
                      <td className="px-2.5 py-3 text-right tabular-nums text-slate-ink whitespace-nowrap">
                        {formatPenFromCents(lot.unit_cost_cents)}
                      </td>
                      <td className="px-2.5 py-3 text-right font-medium tabular-nums text-bark whitespace-nowrap">
                        {formatPenFromCents(lot.unit_price_cents)}
                      </td>
                      <td className="px-2.5 py-3">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
                            sanitary.isFit
                              ? "border-pale-sage bg-soft-canopy text-canopy"
                              : "border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B]"
                          )}
                        >
                          {sanitary.isFit ? (
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden={true} />
                          ) : (
                            <Ban className="h-3.5 w-3.5" aria-hidden={true} />
                          )}
                          <span>{sanitary.label}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <RiskBadge level={riskLevel} />
                      </td>
                    </tr>
                  );
                }
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
