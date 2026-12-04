# Etapa 8 — Clientes y cuentas corrientes

## Entregado

- Alta / edición / activación de clientes (`C-00001`…)
- Cuenta corriente con límite opcional
- Libro de movimientos (`SALE_CHARGE`, `PAYMENT`, `ADJUSTMENT`, `VOID_REVERSAL`)
- Ventas fiadas desde POS (medio `ACCOUNT`) — **no suman efectivo de caja**
- Cobranzas parciales/totales (opcional ingreso a caja si es efectivo)
- Ajustes de saldo con motivo
- Reverso de deuda al anular venta fiada
- Pantalla `/customers` + selector de cliente en POS

## Endpoints

- `GET/POST /api/customers`
- `GET/PATCH /api/customers/:id`
- `POST /api/customers/:id/payments`
- `POST /api/customers/:id/adjustments`
- POS: `customerId` + `ACCOUNT` en pagos

## Cómo probar

1. Clientes → alta con límite de crédito
2. POS → abrir caja → vender con medio “Cuenta corriente” al cliente
3. Ver saldo en Clientes (no cambia el efectivo teórico de caja por el fiado)
4. Cobrar parcial en efectivo con “registrar en caja”
5. Anular la venta → reverso en el libro CC
