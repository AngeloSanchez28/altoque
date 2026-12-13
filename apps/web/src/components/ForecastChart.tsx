"use client";

import React, { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, ChevronDown, ChevronUp, Table2 } from "lucide-react";
import {
  daysBetweenIsoDates,
  formatIsoDateEs,
  formatPenFromCents,
} from "@/lib/format";
import type { Lot, SkuForecast } from "@/types/api";

interface ForecastChartProps {
  lot: Lot;
  skuForecast: SkuForecast | null;
  asOfIso: string;
  modelVersion: string;
}

interface DayChartRow {
  dayLabel: string;
  subLabel: string;
  dateIso: string;
  expectedDemand: number;
  remainingOrWaste: number;
  isExpiryDay: boolean;
  isPostExpiry: boolean;
}

export function ForecastChart({
  lot,
  skuForecast,
  asOfIso,
  modelVersion,
}: ForecastChartProps) {
  const [showTable, setShowTable] = useState(false);

  const daysToExpire = daysBetweenIsoDates(asOfIso, lot.expires_at);
  const expectedSoldBase = lot.risk?.expected_sold_base ?? 0;
  const unitsAtRisk = lot.risk?.units_at_risk ?? 0;
  const estimatedLossCents =
    lot.risk?.estimated_loss_cents ?? unitsAtRisk * lot.unit_cost_cents;

  const chartData = useMemo<DayChartRow[]>(() => {
    const predictions = skuForecast?.daily_predictions ?? [
      { day_offset: 1 as const, date: asOfIso, expected_units: 0 },
      { day_offset: 2 as const, date: asOfIso, expected_units: 0 },
      { day_offset: 3 as const, date: asOfIso, expected_units: 0 },
    ];

    let runningStock = lot.quantity;

    return predictions.map((point) => {
      const offset = point.day_offset;
      const isExpiryDay = offset === daysToExpire;
      const isPostExpiry = offset > daysToExpire;
      const demand = Math.round(point.expected_units);

      let remainingAfterDay = 0;
      if (!isPostExpiry) {
        const consumed = Math.min(runningStock, demand);
        runningStock = Math.max(0, runningStock - consumed);
        remainingAfterDay = runningStock;
      }

      const subLabel =
        offset === 1
          ? isExpiryDay
            ? "Mañana · Vence"
            : "Mañana"
          : isExpiryDay
            ? "Vencimiento"
            : isPostExpiry
              ? "Post-venc."
              : `Día +${offset}`;

      return {
        dayLabel: `D+${offset} ${subLabel}`,
        subLabel,
        dateIso: point.date,
        expectedDemand: demand,
        remainingOrWaste: isPostExpiry ? 0 : remainingAfterDay,
        isExpiryDay,
        isPostExpiry,
      };
    });
  }, [skuForecast, asOfIso, lot.quantity, daysToExpire]);

  const yAxisMax = useMemo(() => {
    const maxDemand = Math.max(
      ...chartData.map((d) => Math.max(d.expectedDemand, d.remainingOrWaste)),
      0
    );
    return Math.max(lot.quantity + 4, maxDemand + 4, 10);
  }, [chartData, lot.quantity]);

  // Factores principales de riesgo calculados sobre hechos del lote
  const riskFactors = useMemo(() => {
    const factors: string[] = [];
    if (daysToExpire <= 1 && daysToExpire >= 0) {
      factors.push(
        `Ventana crítica: el lote vence en ${daysToExpire === 0 ? "hoy" : "1 día (D+1)"}, dejando margen muy corto para rotación normal.`
      );
    } else if (daysToExpire <= 3 && daysToExpire > 1) {
      factors.push(
        `Vencimiento dentro del horizonte activo (D+${daysToExpire}, ${formatIsoDateEs(lot.expires_at)}).`
      );
    }

    if (unitsAtRisk > 0) {
      const pct = lot.quantity > 0 ? Math.round((unitsAtRisk / lot.quantity) * 100) : 0;
      factors.push(
        `Brecha FEFO: el pronóstico espera vender ${expectedSoldBase} uds antes del vencimiento, dejando ${unitsAtRisk} uds en riesgo (${pct}% del lote).`
      );
    }

    if (estimatedLossCents > 0) {
      factors.push(
        `Exposición económica: merma potencial estimada de ${formatPenFromCents(estimatedLossCents)} a costo unitario (${formatPenFromCents(lot.unit_cost_cents)}/ud).`
      );
    }

    if (factors.length === 0) {
      factors.push(
        "El stock disponible queda cubierto por la demanda proyectada dentro del horizonte actual."
      );
    }
    return factors;
  }, [
    daysToExpire,
    lot.expires_at,
    lot.quantity,
    lot.unit_cost_cents,
    unitsAtRisk,
    expectedSoldBase,
    estimatedLossCents,
  ]);

  return (
    <section
      aria-label="Pronóstico de demanda frente al stock FEFO"
      className="rounded-lg border border-pale-sage bg-sheet-white p-5 space-y-5"
    >
      {/* Cabecera */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-canopy">
            Pronóstico SageMaker · D+1 a D+3
          </p>
          <h2 className="mt-1 text-lg font-semibold leading-7 tracking-[-0.2px] text-bark">
            Demanda diaria pronosticada vs. stock FEFO
          </h2>
          <p className="mt-0.5 text-[13px] text-slate-ink tabular-nums">
            Consumo acumulado esperado hasta vencimiento:{" "}
            <strong className="text-bark">{expectedSoldBase} uds</strong> de{" "}
            <strong className="text-bark">{lot.quantity} uds</strong> en lote.
          </p>
        </div>

        {unitsAtRisk > 0 && (
          <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-[#FECACA] bg-[#FEF2F2] px-3 py-1 text-xs font-semibold text-[#B91C1C] tabular-nums">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            <span>{unitsAtRisk} uds en riesgo de merma</span>
          </span>
        )}
      </div>

      {/* Gráfico Recharts */}
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 18, right: 16, left: 0, bottom: 8 }}
            barGap={6}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#ECEAE4" vertical={false} />
            <XAxis
              dataKey="dayLabel"
              tick={{ fill: "#535E5D", fontSize: 12 }}
              axisLine={{ stroke: "#C2CEC8" }}
              tickLine={false}
            />
            <YAxis
              domain={[0, yAxisMax]}
              tick={{ fill: "#535E5D", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              unit=" u"
            />
            <Tooltip
              cursor={{ fill: "#F8F7F4" }}
              contentStyle={{
                backgroundColor: "#FFFFFF",
                borderColor: "#C2CEC8",
                borderRadius: "8px",
                fontSize: "12px",
                color: "#101F1E",
              }}
              formatter={(value, name) => {
                const label =
                  name === "expectedDemand"
                    ? "Demanda esperada"
                    : "Stock remanente / riesgo";
                return [`${value ?? 0} uds`, label];
              }}
            />
            <ReferenceLine
              y={lot.quantity}
              stroke="#104336"
              strokeDasharray="4 4"
              label={{
                value: `Stock FEFO: ${lot.quantity} uds`,
                position: "insideTopRight",
                fill: "#104336",
                fontSize: 11,
                fontWeight: 600,
              }}
            />
            <Bar
              dataKey="expectedDemand"
              name="expectedDemand"
              radius={[4, 4, 0, 0]}
              maxBarSize={42}
            >
              {chartData.map((entry, idx) => (
                <Cell
                  key={`demand-${idx}`}
                  fill={entry.isPostExpiry ? "#AFC4BF" : "#104336"}
                />
              ))}
            </Bar>
            <Bar
              dataKey="remainingOrWaste"
              name="remainingOrWaste"
              radius={[4, 4, 0, 0]}
              maxBarSize={42}
            >
              {chartData.map((entry, idx) => (
                <Cell
                  key={`stock-${idx}`}
                  fill={entry.isExpiryDay && entry.remainingOrWaste > 0 ? "#FECACA" : "#ECEAE4"}
                  stroke={entry.isExpiryDay && entry.remainingOrWaste > 0 ? "#B91C1C" : "#C2CEC8"}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Leyenda y botón de tabla accesible */}
      <div className="flex flex-col gap-3 border-t border-pale-sage pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-ink">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-canopy" aria-hidden="true" />
            Demanda esperada (en vigencia)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm border border-[#B91C1C] bg-[#FECACA]" aria-hidden="true" />
            Merma proyectada al vencimiento
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-sage-mist" aria-hidden="true" />
            Demanda post-vencimiento
          </span>
        </div>

        <button
          id="toggle-forecast-table"
          type="button"
          aria-expanded={showTable}
          onClick={() => setShowTable((prev) => !prev)}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-pale-sage bg-surface-low px-3 py-1.5 text-xs font-medium text-bark hover:bg-surface-container focus:outline-none focus:ring-2 focus:ring-canopy"
        >
          <Table2 className="h-3.5 w-3.5 text-canopy" aria-hidden={true} />
          <span>Ver tabla accesible de datos</span>
          {showTable ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden={true} />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden={true} />
          )}
        </button>
      </div>

      {/* Tabla accesible */}
      {showTable && (
        <div className="overflow-x-auto rounded-md border border-pale-sage">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-pale-sage bg-surface-low font-semibold uppercase tracking-[0.5px] text-slate-ink">
                <th scope="col" className="px-3 py-2">Horizonte</th>
                <th scope="col" className="px-3 py-2">Fecha</th>
                <th scope="col" className="px-3 py-2 text-right">Demanda esperada</th>
                <th scope="col" className="px-3 py-2 text-right">Stock / Merma fin de día</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pale-sage/60">
              {chartData.map((row) => (
                <tr key={row.dayLabel}>
                  <td className="px-3 py-2 font-medium text-bark">{row.dayLabel}</td>
                  <td className="px-3 py-2 tabular-nums text-slate-ink">
                    {formatIsoDateEs(row.dateIso)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-bark">
                    {row.expectedDemand} uds
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-bark">
                    {row.isPostExpiry
                      ? "0 uds (vencido)"
                      : row.isExpiryDay && row.remainingOrWaste > 0
                        ? `${row.remainingOrWaste} uds en riesgo`
                        : `${row.remainingOrWaste} uds`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Factores principales de riesgo y metadatos */}
      <div className="rounded-md border border-pale-sage bg-surface-low p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-[0.6px] text-slate-ink">
            Factores principales de riesgo
          </h3>
          <p className="text-[11px] text-muted-slate">
            Modelo: <span className="font-medium text-bark">{modelVersion}</span> · Corte:{" "}
            <span className="font-medium text-bark">{formatIsoDateEs(asOfIso)}</span>
          </p>
        </div>
        <ul className="list-disc space-y-1 pl-4 text-xs leading-5 text-bark">
          {riskFactors.map((factor, idx) => (
            <li key={idx}>{factor}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
