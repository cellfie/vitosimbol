# Etapa 13 — Configuración del negocio

## Entregado

- Centro `/settings` con secciones: negocio, marcas, límites, seguridad, sándwiches, ventas, caja, tickets, WhatsApp (plantillas + preview), pedidos, reportes, notificaciones, medios de pago, sistema y auditoría
- Modelos tipados: `BusinessProfile`, `OperationalLimits`, `TicketTemplate`, `WhatsappTemplate`, `NotificationRule`, `SystemPreferences`
- Permisos `settings:view` / `settings:edit` (+ `audit:view` para el historial)
- Secretos (`SESSION_SECRET`, `DATABASE_URL`) **no** se editan desde la UI
- Integraciones activas:
  - POS: tope de descuento y venta bajo costo
  - Anulación de ventas: `allowSaleVoid` / `requireVoidReason`
  - Auth: intentos, ventana de bloqueo y TTL de sesión desde límites
  - Reportes: días de alerta de vencimiento
  - Pedidos: dirección obligatoria en delivery y motivo al cancelar
  - Caja: nota obligatoria si la diferencia supera el umbral
- Envío real de WhatsApp queda para la **etapa 14**

## Endpoints

- `GET /api/settings`
- `PATCH /api/settings/business`
- `PATCH /api/settings/brands/:id`
- `PATCH /api/settings/limits`
- `PATCH /api/settings/tickets/:code`
- `PATCH /api/settings/whatsapp`
- `POST /api/settings/whatsapp/preview`
- `PATCH /api/settings/notifications`
- `PATCH /api/settings/system`
- `PATCH /api/settings/payment-methods/:id`
- `GET /api/settings/audit`

## Cómo probar

1. Login admin → menú **Configuración**
2. Editar datos del negocio y guardar
3. Bajar el descuento máximo e intentar una venta POS que lo exceda
4. Preview de una plantilla WhatsApp
5. Revisar sección Auditoría
6. Empleado: no ve Configuración (sin `settings:view`)
