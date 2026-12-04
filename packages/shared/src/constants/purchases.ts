export const PURCHASE_STATUSES = ["DRAFT", "RECEIVED", "VOIDED"] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  DRAFT: "Borrador / pendiente",
  RECEIVED: "Recibida",
  VOIDED: "Anulada",
};

export const SUPPLIER_LEDGER_TYPES = [
  "PURCHASE_CHARGE",
  "PAYMENT",
  "ADJUSTMENT",
  "VOID_REVERSAL",
] as const;

export type SupplierLedgerType = (typeof SUPPLIER_LEDGER_TYPES)[number];

export const SUPPLIER_LEDGER_LABELS: Record<SupplierLedgerType, string> = {
  PURCHASE_CHARGE: "Cargo por compra",
  PAYMENT: "Pago a proveedor",
  ADJUSTMENT: "Ajuste",
  VOID_REVERSAL: "Reverso por anulación",
};
