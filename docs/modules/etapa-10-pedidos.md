# Etapa 10 — Pedidos

## Entregado

- Pedidos `PED-YYYY-000001` (retiro o delivery)
- Cliente registrado opcional + nombre/teléfono; dirección obligatoria en delivery
- Ítems con precio de catálogo (override opcional) y descuento
- Estados: Pendiente → En preparación → Listo → Entregado (o Cancelado)
- Historial de cambios de estado
- Cobro independiente: Sin cobrar / Cobrado
- Inventario independiente: acción “Descontar stock” (`SALE_OUT`); al cancelar se restaura (`RETURN_IN`)
- Pantalla `/orders`

## Endpoints

- `GET/POST /api/orders`
- `GET /api/orders/:id`
- `POST /api/orders/:id/status`
- `POST /api/orders/:id/payment`
- `POST /api/orders/:id/fulfill-inventory`

## Cómo probar

1. Pedidos → Nuevo pedido (retiro o delivery)
2. Avanzar estados desde el detalle
3. Marcar cobrado (sin tocar stock)
4. Descontar stock y verificar Inventario
5. Cancelar un pedido con stock descontado → el stock vuelve
