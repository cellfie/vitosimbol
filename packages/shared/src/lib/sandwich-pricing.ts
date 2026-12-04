export function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}

/** @deprecated Preferí calculateSandwichSaleTotal (precio de venta × cantidad). */
export function calculateSuggestedPrice(totalCost: number, targetMarginPercent: number): number {
  if (targetMarginPercent < 0 || targetMarginPercent >= 100) {
    throw new Error("El margen objetivo debe estar entre 0 y 99.99");
  }
  if (totalCost <= 0) return 0;
  return roundMoney(totalCost / (1 - targetMarginPercent / 100));
}

/**
 * Precio calculado del sándwich = suma (precio venta × cantidad) + costo extra.
 */
export function calculateSandwichSaleTotal(
  ingredientSaleTotal: number,
  extraCost = 0,
): number {
  const ingredients = Number.isFinite(ingredientSaleTotal) ? Math.max(0, ingredientSaleTotal) : 0;
  const extra = Number.isFinite(extraCost) ? Math.max(0, extraCost) : 0;
  return roundMoney(ingredients + extra);
}

/** Margen bruto sobre precio de venta: (precio - costo) / precio. */
export function calculateGrossMarginPercent(salePrice: number, totalCost: number): number | null {
  if (salePrice <= 0) return null;
  return Number((((salePrice - totalCost) / salePrice) * 100).toFixed(2));
}

/** Recargo sobre costo: (precio - costo) / costo. */
export function calculateMarkupPercent(salePrice: number, totalCost: number): number | null {
  if (totalCost <= 0) return null;
  return Number((((salePrice - totalCost) / totalCost) * 100).toFixed(2));
}

export function roundQty(value: number): number {
  return Number(value.toFixed(4));
}
