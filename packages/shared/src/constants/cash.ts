export const CASH_MOVEMENT_TYPES = [
  "OPENING",
  "SALE_IN",
  "SALE_VOID_OUT",
  "CASH_IN",
  "CASH_OUT",
  "WITHDRAWAL",
] as const;

export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];

export const CASH_MOVEMENT_LABELS: Record<CashMovementType, string> = {
  OPENING: "Fondo inicial",
  SALE_IN: "Ingreso por venta",
  SALE_VOID_OUT: "Salida por anulación",
  CASH_IN: "Ingreso manual",
  CASH_OUT: "Egreso manual",
  WITHDRAWAL: "Retiro",
};

/** Tipos que el cajero puede cargar a mano (no los genera el POS). */
export const MANUAL_CASH_MOVEMENT_TYPES = ["CASH_IN", "CASH_OUT", "WITHDRAWAL"] as const;
