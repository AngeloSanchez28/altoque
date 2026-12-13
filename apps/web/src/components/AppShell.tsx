"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  FileSpreadsheet,
  FlaskConical,
  LayoutDashboard,
  Leaf,
  Menu,
  Package,
  ShieldAlert,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useInventory } from "@/lib/inventory-store";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Inicio", icon: LayoutDashboard },
  { href: "/rescate", label: "Centro de rescate", icon: ShieldAlert },
  { href: "/inventario", label: "Inventario", icon: Package },
  { href: "/importar", label: "Importar CSV", icon: FileSpreadsheet },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { meta } = useInventory();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isRouteActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <div className="min-h-screen bg-cream-paper text-bark flex flex-col lg:flex-row">
      {/* Enlace de salto para accesibilidad con teclado */}
      <a
        href="#contenido-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-canopy focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-on-canopy focus:outline-none focus:ring-2 focus:ring-on-canopy"
      >
        Ir al contenido principal
      </a>

      {/* Barra superior móvil */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-canopy-hover bg-canopy px-4 py-3 text-on-canopy lg:hidden">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-on-canopy/15">
            <Leaf className="h-4 w-4 text-on-canopy" aria-hidden={true} />
          </div>
          <div>
            <p className="text-sm font-bold leading-tight">AlToque</p>
            <p className="text-[11px] text-canopy-muted">{meta.business_name}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {meta.is_simulated && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-medium text-[#92400E]">
              <FlaskConical className="h-3 w-3" aria-hidden={true} />
              <span>{meta.badge_label}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="app-sidebar"
            aria-label={mobileOpen ? "Cerrar menú de navegación" : "Abrir menú de navegación"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-on-canopy/10 text-on-canopy hover:bg-on-canopy/20 focus:outline-none focus:ring-2 focus:ring-on-canopy"
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden={true} />
            ) : (
              <Menu className="h-5 w-5" aria-hidden={true} />
            )}
          </button>
        </div>
      </header>

      {/* Overlay móvil */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-bark/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar principal (Arcadia Editorial SaaS - Verde bosque #104336) */}
      <aside
        id="app-sidebar"
        aria-label="Navegación principal"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-72 flex-col justify-between bg-canopy p-6 text-on-canopy transition-transform duration-200 ease-surface lg:static lg:w-64 lg:shrink-0 lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div>
          {/* Marca */}
          <div className="flex items-center justify-between">
            <Link
              href="/"
              onClick={() => setMobileOpen(false)}
              className="flex items-center gap-3 rounded-md focus:outline-none focus:ring-2 focus:ring-on-canopy"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-md bg-on-canopy/15">
                <Leaf className="h-5 w-5 text-on-canopy" aria-hidden={true} />
              </div>
              <div>
                <span className="block text-base font-bold tracking-[-0.2px] text-on-canopy">
                  AlToque
                </span>
                <span className="block text-xs text-canopy-muted">
                  {meta.business_name}
                </span>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Cerrar menú"
              className="rounded-md p-1.5 text-canopy-muted hover:bg-on-canopy/10 hover:text-on-canopy lg:hidden"
            >
              <X className="h-4 w-4" aria-hidden={true} />
            </button>
          </div>

          {/* Enlaces */}
          <nav aria-label="Secciones de AlToque" className="mt-8 space-y-1.5">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = isRouteActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-on-canopy",
                    active
                      ? "bg-on-canopy/15 text-on-canopy"
                      : "text-canopy-muted hover:bg-on-canopy/10 hover:text-on-canopy"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Pie con badge explícito de Datos de ejemplo + metadatos del modelo */}
        <div className="mt-8 border-t border-on-canopy/15 pt-4 space-y-2.5">
          {meta.is_simulated && (
            <div
              role="status"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-medium text-[#92400E]"
            >
              <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
              <span>{meta.badge_label}</span>
            </div>
          )}
          <div className="space-y-0.5 text-[11px] leading-4 text-canopy-muted">
            <p>
              Modelo: <span className="font-medium text-on-canopy">{meta.model_version}</span>
            </p>
            <p>Corte (as_of): {meta.as_of_display}</p>
            <p>Moneda: {meta.currency} · {meta.timezone}</p>
          </div>
        </div>
      </aside>

      {/* Contenido principal */}
      <main
        id="contenido-principal"
        className="flex-1 min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
      >
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
          {children}
        </div>
      </main>
    </div>
  );
}
