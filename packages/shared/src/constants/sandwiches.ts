export const SANDWICH_LAYER_LABELS = [
  "pan",
  "fiambre",
  "queso",
  "verdura",
  "salsa",
  "extra",
] as const;

export type SandwichLayerLabel = (typeof SANDWICH_LAYER_LABELS)[number];

export const SANDWICH_LAYER_DISPLAY: Record<SandwichLayerLabel, string> = {
  pan: "Pan",
  fiambre: "Fiambre",
  queso: "Queso",
  verdura: "Verdura",
  salsa: "Salsa / aderezo",
  extra: "Extra",
};

/** Colores de capa para el constructor visual (orden bottom→top visual). */
export const SANDWICH_LAYER_COLORS: Record<SandwichLayerLabel, string> = {
  pan: "#c4a574",
  fiambre: "#c45c5c",
  queso: "#e8c84a",
  verdura: "#6a9a4e",
  salsa: "#d4783a",
  extra: "#8b7355",
};
