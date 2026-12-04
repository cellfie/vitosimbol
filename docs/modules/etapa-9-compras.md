# Etapa 9 — Compras y proveedores

## Entregado

- Alta/edición de proveedores (`P-00001`…)
- Libro de cuenta corriente de proveedor
- Compras con ítems (`COM-YYYY-000001`)
- Borrador o recepción inmediata
- Recepción: inventario `PURCHASE_IN` una sola vez + WAC + actualización de costo del producto
- Deuda al proveedor al recibir
- Pagos (opcional egreso de caja si es efectivo)
- Anulación: sale stock (`RETURN_OUT`) y reverso de deuda
- Pantalla `/purchases` (tabs Compras / Proveedores)

## Endpoints

- `GET/POST /api/suppliers` · `GET/PATCH /api/suppliers/:id`
- `POST /api/suppliers/:id/payments|adjustments`
- `GET/POST /api/purchases`
- `POST /api/purchases/:id/receive|void`

## Cómo probar

1. Compras → Proveedores → alta
2. Nueva compra con producto, costo y “Recibir ahora”
3. Ver stock en Inventario y deuda en el proveedor
4. Pagar parcial (transferencia o efectivo en caja)
5. Anular compra → stock y deuda se revierten
