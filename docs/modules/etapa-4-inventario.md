# Etapa 4 — Inventario

## Entregado

- Saldos por producto (`inventory_balances`) con **costo promedio ponderado**
- Libro de movimientos tipados (apertura, compra, venta, merma, ajuste, vencimiento, etc.)
- Lotes / vencimientos con consumo FIFO en salidas
- Stock negativo solo con `allowNegative` + `inventory:authorize`
- API reutilizable (`applyInventoryMovement`) para etapas de ventas/compras/sándwiches
- Pantalla `/inventory` (stock, movimientos, vencimientos)

## Permisos

- `inventory:view`
- `inventory:create` (entradas)
- `inventory:authorize` (ajustes, mermas, vencimientos, negativo)

## Cómo probar

1. Login admin → Inventario → Entrada de stock
2. Segunda entrada con otro costo → verificar promedio
3. Merma parcial OK; merma excesiva → 409
4. Empleado: puede ver / cargar entrada; no ajustes sin permiso
