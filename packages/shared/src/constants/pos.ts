export const PAYMENT_METHOD_CODES = [
  "CASH",
  "TRANSFER",
  "MERCADOPAGO",
  "DEBIT",
  "CREDIT",
  "ACCOUNT",
] as const;

export type PaymentMethodCode = (typeof PAYMENT_METHOD_CODES)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodCode, string> = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  MERCADOPAGO: "Mercado Pago / QR",
  DEBIT: "Débito",
  CREDIT: "Crédito",
  ACCOUNT: "Cuenta corriente",
};

export const SALE_ITEM_TYPES = [
  "PRODUCT",
  "SANDWICH_MADE_TO_ORDER",
] as const;

export type SaleItemType = (typeof SALE_ITEM_TYPES)[number];

export const SALE_STATUSES = ["OPEN", "COMPLETED", "VOIDED"] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

export const SALE_KINDS = ["COUNTER", "ORDER"] as const;
export type SaleKind = (typeof SALE_KINDS)[number];

export const SALE_KIND_LABELS: Record<SaleKind, string> = {
  COUNTER: "Mostrador",
  ORDER: "Pedido",
};

export const SALE_CHANNELS = ["PICKUP", "DELIVERY"] as const;
export type SaleChannel = (typeof SALE_CHANNELS)[number];

export const SALE_CHANNEL_LABELS: Record<SaleChannel, string> = {
  PICKUP: "Retiro en local",
  DELIVERY: "Delivery",
};

export const FULFILLMENT_STATUSES = [
  "PENDING",
  "PREPARING",
  "READY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];

export const FULFILLMENT_STATUS_LABELS: Record<FulfillmentStatus, string> = {
  PENDING: "Pendiente",
  PREPARING: "En preparación",
  READY: "Listo",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

/** Transiciones de workflow (incluye cancelación hasta READY). */
export const FULFILLMENT_STATUS_TRANSITIONS: Record<FulfillmentStatus, FulfillmentStatus[]> = {
  PENDING: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const SALE_PAYMENT_STATUSES = ["UNPAID", "PARTIAL", "PAID"] as const;
export type SalePaymentStatus = (typeof SALE_PAYMENT_STATUSES)[number];

export const SALE_PAYMENT_STATUS_LABELS: Record<SalePaymentStatus, string> = {
  UNPAID: "Sin cobrar",
  PARTIAL: "Cobro parcial",
  PAID: "Cobrado",
};

export const CASH_SHIFT_STATUSES = ["OPEN", "CLOSED"] as const;
export type CashShiftStatus = (typeof CASH_SHIFT_STATUSES)[number];
