# Etapa 7 — Caja completa

## Entregado

- Turno de caja único abierto (apertura con fondo inicial)
- Movimientos manuales: ingreso, egreso y retiro (`WITHDRAWAL` requiere `cash:authorize`)
- Arqueo intermedio (teórico vs contado + diferencia)
- Cierre de turno con arqueo final, diferencia y notas
- Resumen del turno: ventas efectivo/digital, anuladas, movimientos
- Historial de turnos cerrados
- Pantalla `/cash` (además de la apertura mínima del POS)

## Modelo

- `cash_shifts`: `expected_cash`, `counted_cash`, `difference`, `closing_notes`
- `cash_counts`: arqueos `INTERIM` | `CLOSING`
- Movimientos con signo: ingresos positivos, egresos/retiros negativos

## Endpoints

- `GET /api/cash/shift` — turno abierto (detalle + resumen)
- `GET /api/cash/shifts` — historial
- `GET /api/cash/shifts/:id`
- `POST /api/cash/shift/open`
- `POST /api/cash/movements`
- `POST /api/cash/count`
- `POST /api/cash/shift/close`

## Cómo probar

1. Login admin → Caja → abrir turno con fondo
2. Registrar ingreso y egreso → ver efectivo teórico
3. Arqueo intermedio con diferencia
4. Cerrar turno contando efectivo → historial muestra diff
5. Desde POS, las ventas en efectivo siguen sumando al teórico del mismo turno
