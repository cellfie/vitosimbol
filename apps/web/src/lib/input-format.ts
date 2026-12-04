/** Formateo en vivo estilo Argentina (es-AR). */

function onlyDigits(value: string) {
  return value.replace(/\D/g, "");
}

/** Interpreta lo tipeado como centavos → "1.234,56". */
export function formatMoneyTyping(raw: string): string {
  const digits = onlyDigits(raw);
  if (!digits) return "";
  const cents = Number(digits);
  if (!Number.isFinite(cents)) return "";
  return (cents / 100).toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** "1.234,56" | "1234,56" | "1234.56" → number */
export function parseMoneyInput(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : trimmed.replace(/,/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Normaliza el texto decimal a formato es-AR con coma.
 * Acepta "0,300", "0.300", ",300" → "0,300".
 */
function normalizeDecimalRaw(raw: string): string {
  let work = raw.replace(/[^\d.,]/g, "");
  if (!work) return "";

  const hasComma = work.includes(",");
  const hasDot = work.includes(".");

  if (hasComma && hasDot) {
    // es-AR: puntos de miles + coma decimal
    work = work.replace(/\./g, "");
  } else if (hasDot && !hasComma) {
    // punto como decimal → coma
    const firstDot = work.indexOf(".");
    work =
      work.slice(0, firstDot).replace(/\./g, "") +
      "," +
      work.slice(firstDot + 1).replace(/\./g, "");
  }

  return work;
}

/**
 * Cantidad en vivo:
 * - enteros (u): 1.234
 * - decimales (kg/L): 0,300 / 1.234,5678
 */
export function formatQtyTyping(
  raw: string,
  allowsDecimal: boolean,
  maxDecimals = 4,
): string {
  if (!allowsDecimal) {
    const digits = onlyDigits(raw);
    if (!digits) return "";
    return Number(digits).toLocaleString("es-AR", { maximumFractionDigits: 0 });
  }

  const cleaned = normalizeDecimalRaw(raw);
  if (!cleaned) return "";

  const firstComma = cleaned.indexOf(",");
  let intPart = firstComma === -1 ? cleaned : cleaned.slice(0, firstComma);
  let fracPart =
    firstComma === -1 ? "" : cleaned.slice(firstComma + 1).replace(/,/g, "");

  intPart = onlyDigits(intPart);
  fracPart = onlyDigits(fracPart).slice(0, maxDecimals);

  if (!intPart && !fracPart && !cleaned.includes(",")) return "";
  if (!intPart) intPart = "0";

  const formattedInt = Number(intPart).toLocaleString("es-AR", {
    maximumFractionDigits: 0,
  });

  if (cleaned.includes(",")) {
    return `${formattedInt},${fracPart}`;
  }
  return formattedInt;
}

/** "0,300" | "1.234,5" | "0.300" → number */
export function parseQtyInput(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : trimmed.replace(/,/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

/** Muestra una cantidad numérica en es-AR (para detalle / edición). */
export function formatQtyDisplay(
  value: number,
  allowsDecimal: boolean,
  maxDecimals = 4,
): string {
  if (!Number.isFinite(value)) return "";
  if (!allowsDecimal) {
    return Math.round(value).toLocaleString("es-AR", { maximumFractionDigits: 0 });
  }
  return value.toLocaleString("es-AR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}
