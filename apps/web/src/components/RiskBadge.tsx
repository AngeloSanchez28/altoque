import React from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { RiskLevel } from "@/types/api";

interface RiskBadgeProps {
  level: RiskLevel;
  className?: string;
}

const RISK_CONFIG: Record<
  RiskLevel,
  {
    label: string;
    classes: string;
    Icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  }
> = {
  high: {
    label: "Riesgo alto",
    classes: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]",
    Icon: AlertTriangle,
  },
  medium: {
    label: "Riesgo medio",
    classes: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
    Icon: ShieldAlert,
  },
  low: {
    label: "Riesgo bajo",
    classes: "bg-soft-canopy text-canopy border-pale-sage",
    Icon: CheckCircle2,
  },
  outside_horizon: {
    label: "Fuera de horizonte (>3 días)",
    classes: "bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]",
    Icon: Clock,
  },
  expired: {
    label: "Lote vencido / No apto",
    classes: "bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]",
    Icon: Ban,
  },
  unfit: {
    label: "No apto / Retirado",
    classes: "bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]",
    Icon: Ban,
  },
};

export function RiskBadge({ level, className }: RiskBadgeProps) {
  const { label, classes, Icon } = RISK_CONFIG[level];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-4 whitespace-nowrap",
        classes,
        className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
      <span>{label}</span>
    </span>
  );
}
