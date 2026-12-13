import type { Metadata } from "next";
import { DM_Sans } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import { InventoryProvider } from "@/lib/inventory-store";
import { QueryProvider } from "@/lib/query-provider";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-dm-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AlToque — Copiloto de Inventario Perecible",
  description:
    "Rescata tu inventario antes de que venza. Pronóstico a 3 días, priorización FEFO y simulación de descuentos para comercios.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={dmSans.variable}>
      <body className="font-sans antialiased bg-cream-paper text-bark">
        <QueryProvider>
          <InventoryProvider>
            <AppShell>{children}</AppShell>
          </InventoryProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
