# Etapa 14 — Tickets / WhatsApp

## Entregado

- Ticket POS alimentado por `TicketTemplate` + `BusinessProfile` (header, pie, contacto, ancho)
- Reimpresión desde historial POS (respeta `allowTicketReprint`)
- Compose WhatsApp vía `wa.me` (sin Meta Cloud API ni AFIP):
  - Venta → plantilla `SALE`
  - Pedido → `ORDER` / `ORDER_READY` según estado
  - Cliente → `DEBT` / `THANKS` según saldo
- Si no hay teléfono, se pide al operador
- Auditoría de cada compose

## Endpoints

- `GET /api/pos/sales/:id/ticket` (enriquecido)
- `POST /api/pos/sales/:id/whatsapp`
- `POST /api/orders/:id/whatsapp`
- `POST /api/customers/:id/whatsapp`

## Cómo probar

1. Configuración → Tickets: editar encabezado/pie
2. POS → cobrar → se abre ticket con datos del negocio
3. Historial → Ticket / WhatsApp
4. Pedidos → WhatsApp en detalle
5. Clientes con deuda → WhatsApp (plantilla deuda)
