/**
 * Normaliza teléfonos argentinos a dígitos internacionales (sin +).
 * Ej: 3815550000 → 5493815550000
 */
export function normalizeArgentinaPhone(raw?: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;

  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("54")) {
    // ya internacional
  } else if (digits.startsWith("0")) {
    digits = `54${digits.slice(1)}`;
  } else if (digits.length === 10) {
    // típico móvil sin 0 ni 15: área + número
    digits = `54${digits}`;
  } else if (digits.length === 11 && digits.startsWith("15")) {
    digits = `54${digits.slice(2)}`;
  } else {
    digits = `54${digits}`;
  }

  // Asegurar prefijo móvil 9 si parece número local AR de 10 dígitos tras 54
  if (digits.startsWith("54") && !digits.startsWith("549") && digits.length === 12) {
    digits = `549${digits.slice(2)}`;
  }

  if (digits.length < 11 || digits.length > 15) return null;
  return digits;
}

export function buildWhatsappUrl(phoneDigits: string, message: string) {
  const text = encodeURIComponent(message);
  return `https://wa.me/${phoneDigits}?text=${text}`;
}

export function renderTemplate(
  body: string,
  vars: Partial<Record<string, string>>,
) {
  let out = body;
  for (const [key, value] of Object.entries(vars)) {
    if (value == null) continue;
    out = out.split(key).join(value);
  }
  return out;
}
