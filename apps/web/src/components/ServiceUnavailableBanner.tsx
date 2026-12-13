"use client";

import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import type { ApiClientError } from "@/lib/api";

interface ServiceUnavailableBannerProps {
  error: ApiClientError | null;
  onRetry: () => void;
  isRetrying?: boolean;
}

export function ServiceUnavailableBanner({
  error,
  onRetry,
  isRetrying = false,
}: ServiceUnavailableBannerProps) {
  if (!error) return null;

  const is503 = error.isServiceUnavailable;

  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B] sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]"
          aria-hidden={true}
        />
        <div>
          <p className="font-semibold">
            {is503
              ? "Servicio de pronóstico temporalmente no disponible (503)"
              : `No se pudo completar la solicitud (${error.code})`}
          </p>
          <p className="mt-0.5 text-[13px] text-[#7F1D1D]">{error.message}</p>
          {error.requestId && (
            <p className="mt-1 font-mono text-[11px] text-[#991B1B]/80">
              ID de solicitud: {error.requestId}
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onRetry}
        disabled={isRetrying}
        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-[#FCA5A5] bg-sheet-white px-3.5 py-2 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2] disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
      >
        <RefreshCw
          className={`h-3.5 w-3.5 ${isRetrying ? "animate-spin" : ""}`}
          aria-hidden={true}
        />
        <span>{isRetrying ? "Reintentando..." : "Reintentar"}</span>
      </button>
    </div>
  );
}
