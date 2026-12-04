export const SETTINGS_SECTIONS = [
  "business",
  "brands",
  "categories",
  "limits",
  "security",
  "sandwiches",
  "sales",
  "cash",
  "tickets",
  "whatsapp",
  "orders",
  "reports",
  "notifications",
  "payments",
  "system",
  "users",
  "permissions",
  "audit",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  business: "Negocio",
  brands: "Marcas",
  categories: "Categorías",
  limits: "Límites operativos",
  security: "Seguridad",
  sandwiches: "Sándwiches",
  sales: "Ventas",
  cash: "Caja y pagos",
  tickets: "Tickets",
  whatsapp: "WhatsApp",
  orders: "Pedidos",
  reports: "Reportes",
  notifications: "Notificaciones",
  payments: "Medios de pago",
  system: "Sistema",
  users: "Usuarios",
  permissions: "Permisos",
  audit: "Auditoría",
};

export const TICKET_TEMPLATE_CODES = ["INTERNAL"] as const;
export type TicketTemplateCode = (typeof TICKET_TEMPLATE_CODES)[number];

export const WHATSAPP_TEMPLATE_CODES = [
  "SALE",
  "ORDER",
  "ORDER_READY",
  "DEBT",
  "THANKS",
] as const;
export type WhatsappTemplateCode = (typeof WHATSAPP_TEMPLATE_CODES)[number];

export const WHATSAPP_TEMPLATE_LABELS: Record<WhatsappTemplateCode, string> = {
  SALE: "Mensaje de venta",
  ORDER: "Mensaje de pedido",
  ORDER_READY: "Pedido listo",
  DEBT: "Mensaje de deuda",
  THANKS: "Agradecimiento",
};

export const WHATSAPP_TEMPLATE_VARIABLES = [
  "{cliente}",
  "{numero_venta}",
  "{fecha}",
  "{productos}",
  "{total}",
  "{saldo}",
  "{estado_pedido}",
] as const;

export const NOTIFICATION_RULE_CODES = [
  "LOW_STOCK",
  "NEGATIVE_STOCK",
  "EXPIRY",
  "CASH_DIFF",
  "DEBT",
  "OPS_ERROR",
] as const;
export type NotificationRuleCode = (typeof NOTIFICATION_RULE_CODES)[number];

export const NOTIFICATION_RULE_LABELS: Record<NotificationRuleCode, string> = {
  LOW_STOCK: "Stock bajo",
  NEGATIVE_STOCK: "Stock negativo",
  EXPIRY: "Vencimientos",
  CASH_DIFF: "Diferencias de caja",
  DEBT: "Deudas",
  OPS_ERROR: "Errores operativos",
};

export const DEFAULT_WHATSAPP_TEMPLATES: Record<
  WhatsappTemplateCode,
  { name: string; body: string }
> = {
  SALE: {
    name: "Venta",
    body: "Hola {cliente}, gracias por tu compra {numero_venta} del {fecha}. Total: {total}. {productos}",
  },
  ORDER: {
    name: "Pedido recibido",
    body: "Hola {cliente}, recibimos tu pedido. Estado: {estado_pedido}. Total: {total}.",
  },
  ORDER_READY: {
    name: "Pedido listo",
    body: "Hola {cliente}, tu pedido está {estado_pedido}. ¡Te esperamos!",
  },
  DEBT: {
    name: "Recordatorio de deuda",
    body: "Hola {cliente}, te recordamos un saldo pendiente de {saldo}. Gracias.",
  },
  THANKS: {
    name: "Agradecimiento",
    body: "Hola {cliente}, ¡gracias por elegirnos! Equipo Símbol & Vito.",
  },
};
