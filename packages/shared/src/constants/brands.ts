export const BRAND_CODES = {
  SIMBOL: "SIMBOL",
  VITO: "VITO",
} as const;

export type BrandCode = (typeof BRAND_CODES)[keyof typeof BRAND_CODES];

export const BRANDS = [
  {
    code: BRAND_CODES.SIMBOL,
    name: "Cabaña El Símbol",
    tagline: "Charcutería",
  },
  {
    code: BRAND_CODES.VITO,
    name: "Vito",
    tagline: "Saludables",
  },
] as const;
