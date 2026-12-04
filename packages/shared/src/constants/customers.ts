export const CUSTOMER_LEDGER_TYPES = [
  "SALE_CHARGE",
  "PAYMENT",
  "ADJUSTMENT",
  "VOID_REVERSAL",
] as const;

export type CustomerLedgerType = (typeof CUSTOMER_LEDGER_TYPES)[number];

export const CUSTOMER_LEDGER_LABELS: Record<CustomerLedgerType, string> = {
  SALE_CHARGE: "Cargo por venta",
  PAYMENT: "Cobranza",
  ADJUSTMENT: "Ajuste",
  VOID_REVERSAL: "Reverso por anulación",
};
