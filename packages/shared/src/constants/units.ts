export const DEFAULT_UNITS = [
  { code: "KG", name: "Kilogramo", symbol: "kg", allowsDecimal: true, sortOrder: 1 },
  { code: "L", name: "Litro", symbol: "L", allowsDecimal: true, sortOrder: 2 },
  { code: "UNIT", name: "Unidad", symbol: "u", allowsDecimal: false, sortOrder: 3 },
  { code: "SLICE", name: "Feta", symbol: "ft", allowsDecimal: false, sortOrder: 4 },
  { code: "PACK", name: "Paquete", symbol: "pq", allowsDecimal: false, sortOrder: 5 },
  { code: "BAG", name: "Bolsa", symbol: "bl", allowsDecimal: false, sortOrder: 6 },
] as const;

/** Unidades legacy que no deben usarse como base (ej. gramo → usar kg con decimales). */
export const LEGACY_UNIT_CODES = ["G"] as const;
