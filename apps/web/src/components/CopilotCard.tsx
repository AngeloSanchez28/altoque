"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  PauseCircle,
  Sparkles,
} from "lucide-react";
import { ApiClientError, postCopilot, postIntervention } from "@/lib/api";
import { formatPenFromCents } from "@/lib/format";
import {
  computeDemoCopilot,
  createDemoIntervention,
} from "@/lib/whatif-demo";
import { cn } from "@/lib/utils";
import type { PromoChannelLabel } from "./ScenarioSlider";
import type {
  CopilotResponse,
  CopilotTone,
  InterventionResponse,
  Lot,
  ScenarioResponse,
} from "@/types/api";

interface CopilotCardProps {
  lot: Lot;
  scenario: ScenarioResponse;
  channel: PromoChannelLabel;
  isLiveApi: boolean;
  modelVersion: string;
  onDecisionApproved: (intervention: InterventionResponse) => void;
}

const TONE_OPTIONS: { id: CopilotTone; label: string }[] = [
  { id: "cercano", label: "Cercano" },
  { id: "directo", label: "Directo" },
  { id: "urgente", label: "Urgente" },
];

export function CopilotCard({
  lot,
  scenario,
  channel,
  isLiveApi,
  modelVersion,
  onDecisionApproved,
}: CopilotCardProps) {
  const [tone, setTone] = useState<CopilotTone>("cercano");
  const [copilot, setCopilot] = useState<CopilotResponse | null>(null);
  const [editableCopy, setEditableCopy] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);

  const [copiedToast, setCopiedToast] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [interventionError, setInterventionError] = useState<string | null>(
    null
  );
  const [approvedIntervention, setApprovedIntervention] =
    useState<InterventionResponse | null>(null);

  // Si cambia el escenario seleccionado, marcar que el plan previo corresponde a otro escenario
  const isStalePlan =
    copilot !== null && copilot.scenario_id !== scenario.scenario_id;

  useEffect(() => {
    if (!copiedToast) return;
    const timer = window.setTimeout(() => setCopiedToast(false), 2600);
    return () => window.clearTimeout(timer);
  }, [copiedToast]);

  const handleGeneratePlan = async () => {
    if (isGenerating || !scenario.feasible) return;
    setIsGenerating(true);
    setCopilotError(null);

    try {
      if (isLiveApi) {
        const res = await postCopilot({
          scenarioId: scenario.scenario_id,
          tone,
        });
        setCopilot(res);
        setEditableCopy(res.whatsapp_copy);
      } else {
        await new Promise((resolve) => window.setTimeout(resolve, 420));
        const res = computeDemoCopilot({
          lot,
          scenario,
          tone,
          channelLabel: channel,
        });
        setCopilot(res);
        setEditableCopy(res.whatsapp_copy);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setCopilotError(err.message);
      } else {
        setCopilotError(
          "No se pudo generar el plan con Amazon Bedrock. Intenta nuevamente."
        );
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!editableCopy.trim()) return;
    try {
      await navigator.clipboard.writeText(editableCopy);
      setCopiedToast(true);
    } catch {
      setCopiedToast(true);
    }
  };

  const handleRegisterDecision = async () => {
    if (isRegistering || !scenario.feasible) return;
    setIsRegistering(true);
    setInterventionError(null);

    try {
      let res: InterventionResponse;
      if (isLiveApi) {
        res = await postIntervention({
          scenarioId: scenario.scenario_id,
          approvedCopy: editableCopy.trim() || null,
          notes: `Canal ${channel} · Descuento ${scenario.discount_pct}%`,
        });
      } else {
        await new Promise((resolve) => window.setTimeout(resolve, 300));
        res = createDemoIntervention({
          lot,
          scenario,
          approvedCopy: editableCopy.trim(),
          modelVersion,
        });
      }
      setApprovedIntervention(res);
      onDecisionApproved(res);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setInterventionError(err.message);
      } else {
        setInterventionError(
          "No se pudo registrar la decisión en este momento. Intenta nuevamente."
        );
      }
    } finally {
      setIsRegistering(false);
    }
  };

  const stopReorderAdvice =
    copilot?.rescue_plan[0] ??
    `Pausar reposición de ${lot.name} hasta agotar ${lot.lot_id}.`;

  return (
    <section
      aria-label="Plan de rescate con Amazon Bedrock"
      className="rounded-lg border border-pale-sage bg-sheet-white p-5 space-y-5"
    >
      {/* Cabecera */}
      <div className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-canopy">
          Copiloto predictivo · Amazon Bedrock
        </p>
        <h2 className="text-lg font-semibold leading-7 tracking-[-0.2px] text-bark">
          Plan de rescate y copy promocional
        </h2>
        <p className="text-xs text-slate-ink">
          Se genera bajo demanda usando únicamente las cifras calculadas por el optimizador.
        </p>
      </div>

      {/* Selector de tono + botón generar */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-ink">Tono del mensaje:</span>
          <div
            role="tablist"
            aria-label="Tono del mensaje promocional"
            className="inline-flex rounded-md border border-pale-sage bg-surface-low p-0.5"
          >
            {TONE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={tone === opt.id}
                onClick={() => setTone(opt.id)}
                className={cn(
                  "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                  tone === opt.id
                    ? "bg-canopy text-on-canopy"
                    : "text-slate-ink hover:text-bark"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={isGenerating || !scenario.feasible}
          onClick={() => void handleGeneratePlan()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-canopy px-4 py-2.5 text-sm font-medium text-on-canopy hover:bg-canopy-hover disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-canopy focus:ring-offset-2"
        >
          {isGenerating ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden={true} />
          ) : (
            <Sparkles className="h-4 w-4" aria-hidden={true} />
          )}
          <span>
            {isGenerating
              ? "Generando plan con Bedrock..."
              : copilot
                ? "Regenerar plan con AlToque (Bedrock)"
                : "Generar plan con AlToque (Bedrock)"}
          </span>
        </button>

        {!scenario.feasible && (
          <p className="text-xs text-[#B91C1C]">
            Selecciona un descuento factible (sobre el costo unitario) para generar el plan promocional.
          </p>
        )}
      </div>

      {/* Error de Bedrock */}
      {copilotError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{copilotError}</span>
        </div>
      )}

      {/* Contenido generado por Bedrock */}
      {copilot && (
        <div className="space-y-4">
          {isStalePlan && (
            <div
              role="status"
              className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]"
            >
              Cambiaste el descuento o sensibilidad. Pulsa{" "}
              <strong>Regenerar plan</strong> para actualizar el texto con las nuevas cifras.
            </div>
          )}

          {/* Qué compra frenar */}
          <div className="rounded-md border border-pale-sage bg-soft-canopy/70 p-3.5 space-y-1">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.6px] text-canopy">
              <PauseCircle className="h-3.5 w-3.5" aria-hidden={true} />
              <span>Qué compra frenar</span>
            </p>
            <p className="text-xs leading-5 font-medium text-bark">
              {stopReorderAdvice}
            </p>
          </div>

          {/* Explicación del riesgo y plan */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.6px] text-slate-ink">
              Explicación del riesgo y plan de rescate
            </h3>
            <p className="text-xs leading-5 text-bark">{copilot.explanation}</p>
            <ul className="list-disc space-y-1 pl-4 text-xs leading-5 text-slate-ink">
              {copilot.rescue_plan.map((stepText, idx) => (
                <li key={idx}>{stepText}</li>
              ))}
            </ul>
            <p className="text-[11px] text-muted-slate">
              Cifras calculadas por el servidor (FEFO + optimizador):{" "}
              <span className="font-medium text-bark tabular-nums">
                {copilot.grounded_figures.discount_pct}% ·{" "}
                {formatPenFromCents(copilot.grounded_figures.promotional_price_cents)} ·{" "}
                {copilot.grounded_figures.expected_sold} uds salvadas
              </span>
              {copilot.used_fallback ? " · Plantilla de respaldo" : ` · ${copilot.model_id}`}
            </p>
          </div>

          {/* Copy promocional editable + botón copiar WhatsApp */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="whatsapp-copy-textarea"
                className="text-xs font-semibold uppercase tracking-[0.6px] text-slate-ink"
              >
                Copy promocional editable
              </label>
              {copiedToast && (
                <span
                  role="status"
                  className="inline-flex items-center gap-1 rounded-full bg-soft-canopy px-2.5 py-0.5 text-[11px] font-medium text-canopy"
                >
                  <Check className="h-3 w-3" aria-hidden={true} />
                  <span>Copiado para WhatsApp</span>
                </span>
              )}
            </div>

            <textarea
              id="whatsapp-copy-textarea"
              rows={4}
              value={editableCopy}
              onChange={(e) => setEditableCopy(e.target.value)}
              className="w-full rounded-sm border border-pale-sage bg-surface-low p-3 text-xs leading-5 text-bark focus:border-canopy focus:bg-sheet-white focus:outline-none focus:ring-2 focus:ring-canopy/20"
            />

            <button
              type="button"
              onClick={() => void handleCopyWhatsApp()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-pale-sage bg-sheet-white px-3.5 py-2 text-xs font-medium text-canopy hover:border-canopy hover:bg-soft-canopy focus:outline-none focus:ring-2 focus:ring-canopy"
            >
              {copiedToast ? (
                <Check className="h-3.5 w-3.5" aria-hidden={true} />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden={true} />
              )}
              <span>
                {copiedToast ? "¡Mensaje copiado!" : "Copiar para WhatsApp"}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Registro de decisión (POST /v1/interventions) */}
      <div className="border-t border-pale-sage pt-4 space-y-2.5">
        {interventionError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{interventionError}</span>
          </div>
        )}

        {approvedIntervention &&
        approvedIntervention.scenario_id === scenario.scenario_id ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-md border border-canopy bg-soft-canopy p-3.5 text-xs text-canopy"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <div>
              <p className="font-semibold">
                Decisión registrada ({approvedIntervention.intervention_id})
              </p>
              <p className="mt-0.5 text-slate-ink">
                Escenario {scenario.discount_pct}% aprobado para {lot.lot_id}.
              </p>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={isRegistering || !scenario.feasible}
            onClick={() => void handleRegisterDecision()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-canopy bg-sheet-white px-4 py-2.5 text-sm font-semibold text-canopy hover:bg-soft-canopy disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-canopy"
          >
            {isRegistering ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden={true} />
            ) : (
              <CheckCircle2 className="h-4 w-4" aria-hidden={true} />
            )}
            <span>
              {isRegistering ? "Registrando decisión..." : "Registrar decisión"}
            </span>
          </button>
        )}

        <p className="text-[11px] text-muted-slate text-center">
          Guarda la aprobación del escenario hipotético; las decisiones requieren aprobación humana y no afirman ventas reales.
        </p>
      </div>
    </section>
  );
}
