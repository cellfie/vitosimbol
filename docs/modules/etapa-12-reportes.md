# Etapa 12 — Reportes

## Entregado

- Dashboard `/reports` con filtros por fecha y marca
- Ventas del período, por día, por marca, top productos/sándwiches y medios de cobro
- Stock bajo y vencimientos (14 días)
- Estado de caja (turno abierto + últimos cierres)
- Cuentas por cobrar / por pagar
- Ganancia bruta y neto estimado solo con `reports:sensitive`
- Export CSV (abre en Excel) con `reports:export`

## Endpoints

- `GET /api/reports/dashboard?from=&to=&brandId=`
- `GET /api/reports/export?kind=sales|inventory-low|receivables|payables&from=&to=`

## Cómo probar

1. Reportes → elegir rango del mes
2. Ver KPIs y gráficos en Resumen
3. Revisar Ventas / Inventario / Caja·CC
4. Con admin: exportar CSV ventas
5. Empleado: ve reportes pero no ganancias ni export
