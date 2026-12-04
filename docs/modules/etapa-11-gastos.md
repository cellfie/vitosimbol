# Etapa 11 — Gastos (retirada)

El módulo de gastos independiente fue **eliminado**.

Los egresos / gastos se registran ahora como **movimientos manuales de caja**:
- `CASH_IN` — ingreso manual
- `CASH_OUT` — egreso manual (gasto)
- `WITHDRAWAL` — retiro

Pantalla: `/cash` (filtro «Mov. manuales»).

Migración: `20260330400000_drop_expenses` (borra tablas y permisos `expenses:*`).
