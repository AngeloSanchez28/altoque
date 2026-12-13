# Fixtures Demo (Datos Simulados para Integracion)

Estos archivos CSV son **datos simulados exclusivamente para pruebas de integracion y desarrollo** (`is_simulated=true`). No representan ventas reales ni sustituyen la validacion del dataset en el Gate H4 (`AT-03`).

## Cobertura de casos (as_of de referencia: `2026-12-12`, `America/Lima`, moneda `PEN`)
- **Dominio:** 5 SKUs de panaderia alineados con la fuente priorizada (*French Bakery Daily Sales*).
- **FEFO multi-lote:** `TRADITIONAL-BAGUETTE` tiene dos lotes en horizonte (`LOT-BAG-01` vence `D+1`, `LOT-BAG-02` vence `D+3`) para validar asignacion FEFO sin doble conteo.
- **Fuera de horizonte:** `LOT-CRO-02` vence `2026-12-19` (`> D+3`) para verificar `analysis_status=outside_horizon`.
- **Vencido:** `LOT-BAN-01` vencio `2026-12-11` (`< as_of`) para verificar bloqueo `409`.
