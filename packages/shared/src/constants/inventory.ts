export const INVENTORY_MOVEMENT_TYPES = [
  "OPENING",
  "PURCHASE_IN",
  "SALE_OUT",
  "SANDWICH_CONSUME",
  "PRODUCTION_IN",
  "PRODUCTION_OUT",
  "RETURN_IN",
  "RETURN_OUT",
  "ADJUSTMENT",
  "WASTE",
  "EXPIRY",
  "UNIT_OPEN",
  "UNIT_CLOSE",
] as const;

export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number];

export const INVENTORY_MOVEMENT_LABELS: Record<InventoryMovementType, string> = {
  OPENING: "Stock inicial",
  PURCHASE_IN: "Entrada por compra",
  SALE_OUT: "Salida por venta",
  SANDWICH_CONSUME: "Consumo sándwich",
  PRODUCTION_IN: "Producción (entrada)",
  PRODUCTION_OUT: "Producción (salida ingredientes)",
  RETURN_IN: "Devolución (entrada)",
  RETURN_OUT: "Devolución (salida)",
  ADJUSTMENT: "Ajuste",
  WASTE: "Merma",
  EXPIRY: "Vencimiento",
  UNIT_OPEN: "Apertura de unidad",
  UNIT_CLOSE: "Cierre de unidad",
};
