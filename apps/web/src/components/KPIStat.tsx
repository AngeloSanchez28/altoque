import React from "react";
import { cn } from "@/lib/utils";

interface KPIStatProps {
  eyebrow: string;
  value: string;
  subtitle: string;
  accent?: "default" | "canopy" | "danger";
  isLoading?: boolean;
  className?: string;
}

export function KPIStat({
  eyebrow,
  value,
  subtitle,
  accent = "default",
  isLoading = false,
  className,
}: KPIStatProps) {
  return (
    <article
      className={cn(
        "rounded-lg border border-pale-sage bg-sheet-white p-5 transition-colors duration-150",
        className
      )}
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.7px] text-slate-ink">
        {eyebrow}
      </p>
      {isLoading ? (
        <div className="mt-3 space-y-2" aria-busy="true" aria-label="Cargando indicador">
          <div className="h-8 w-32 animate-pulse rounded bg-surface-container" />
          <div className="h-4 w-44 animate-pulse rounded bg-surface-container" />
        </div>
      ) : (
        <>
          <p
            className={cn(
              "mt-2 text-[28px] font-bold leading-[34px] tracking-[-0.4px] tabular-nums",
              accent === "canopy" && "text-canopy",
              accent === "danger" && "text-[#B91C1C]",
              accent === "default" && "text-bark"
            )}
          >
            {value}
          </p>
          <p className="mt-1.5 text-[13px] leading-[18px] text-slate-ink">
            {subtitle}
          </p>
        </>
      )}
    </article>
  );
}
