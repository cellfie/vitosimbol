# Etapa 6 — POS

## Entregado

- Pantalla de ventas rápida (catálogo, búsqueda/código, categorías, sándwiches)
- Carrito editable con productos por peso y descuento
- Sándwiches: al momento (consume ingredientes) o preparado (sale stock terminado)
- Pagos mixtos (efectivo con vuelto, transferencia, MP/QR, débito, crédito)
- Pagos digitales quedan `PENDING` hasta confirmación manual del cajero
- Ticket interno imprimible (sin AFIP)
- Historial + anulación con restauración de stock
- Numeración `V-YYYY-000001`
- Apertura mínima de turno de caja (cierre/arqueo completo: ver Etapa 7)

## Endpoints

- `GET /api/pos/catalog|payment-methods|shift|sales`
- `POST /api/pos/shift/open`
- `POST /api/pos/sales`
- `GET /api/pos/sales/:id/ticket`
- `POST /api/pos/sales/:id/void`

## Cómo probar

1. Login → POS → abrir turno con fondo
2. Agregar producto y/o sándwich → cobrar en efectivo con vuelto
3. Ver ticket / historial
4. Anular venta → stock vuelve
