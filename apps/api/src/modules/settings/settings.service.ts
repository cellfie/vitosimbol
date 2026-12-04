import { randomUUID } from "node:crypto";
import type {
  UpdateBrandSettingsInput,
  UpdateBusinessProfileInput,
  UpdateNotificationRuleInput,
  UpdateOperationalLimitsInput,
  UpdatePaymentMethodSettingsInput,
  UpdateSystemPreferencesInput,
  UpdateTicketTemplateInput,
  UpdateWhatsappTemplateInput,
} from "@cabana/shared";
import {
  DEFAULT_WHATSAPP_TEMPLATES,
  NOTIFICATION_RULE_CODES,
  NOTIFICATION_RULE_LABELS,
  WHATSAPP_TEMPLATE_CODES,
  renderTemplate,
} from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";

const SINGLETON_KEY = "default";

function emptyToNull(value?: string | null) {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export async function ensureSettingsDefaults() {
  const existingProfile = await prisma.businessProfile.findUnique({
    where: { key: SINGLETON_KEY },
  });
  if (!existingProfile) {
    await prisma.businessProfile.create({
      data: {
        id: randomUUID(),
        key: SINGLETON_KEY,
        tradeName: "Cabaña El Símbol & Vito",
        legalName: "Cabaña El Símbol & Vito",
        city: "Tucumán",
        province: "Tucumán",
        currency: "ARS",
        timezone: "America/Argentina/Tucuman",
      },
    });
  }

  const existingLimits = await prisma.operationalLimits.findUnique({
    where: { key: SINGLETON_KEY },
  });
  if (!existingLimits) {
    await prisma.operationalLimits.create({
      data: { id: randomUUID(), key: SINGLETON_KEY },
    });
  }

  const existingPrefs = await prisma.systemPreferences.findUnique({
    where: { key: SINGLETON_KEY },
  });
  if (!existingPrefs) {
    await prisma.systemPreferences.create({
      data: { id: randomUUID(), key: SINGLETON_KEY },
    });
  }

  const ticket = await prisma.ticketTemplate.findUnique({ where: { code: "INTERNAL" } });
  if (!ticket) {
    await prisma.ticketTemplate.create({
      data: {
        id: randomUUID(),
        code: "INTERNAL",
        name: "Ticket interno",
        headerText: "Cabaña El Símbol & Vito",
        footerText: "Gracias por su compra",
        customMessage: "Comprobante interno — no válido como factura",
        showLogo: false,
        showAddress: true,
        showPhone: true,
        showWhatsapp: true,
        paperWidthMm: 80,
        copies: 1,
        isActive: true,
      },
    });
  }

  for (const code of WHATSAPP_TEMPLATE_CODES) {
    const exists = await prisma.whatsappTemplate.findUnique({ where: { code } });
    if (!exists) {
      const def = DEFAULT_WHATSAPP_TEMPLATES[code];
      await prisma.whatsappTemplate.create({
        data: {
          id: randomUUID(),
          code,
          name: def.name,
          body: def.body,
          isActive: true,
        },
      });
    }
  }

  for (const code of NOTIFICATION_RULE_CODES) {
    const exists = await prisma.notificationRule.findUnique({ where: { code } });
    if (!exists) {
      await prisma.notificationRule.create({
        data: {
          id: randomUUID(),
          code,
          enabled: true,
          threshold: code === "EXPIRY" ? 14 : code === "CASH_DIFF" ? 0 : null,
          notes: NOTIFICATION_RULE_LABELS[code],
        },
      });
    }
  }
}

export async function getOperationalLimits() {
  await ensureSettingsDefaults();
  return prisma.operationalLimits.findUniqueOrThrow({ where: { key: SINGLETON_KEY } });
}

export function serializeLimits(limits: Awaited<ReturnType<typeof getOperationalLimits>>) {
  return {
    maxDiscountPercent: toNumber(limits.maxDiscountPercent),
    maxPriceVariancePercent: toNumber(limits.maxPriceVariancePercent),
    allowSalesBelowCost: limits.allowSalesBelowCost,
    allowNegativeStock: limits.allowNegativeStock,
    allowSaleVoid: limits.allowSaleVoid,
    allowTicketReprint: limits.allowTicketReprint,
    allowStockAdjustments: limits.allowStockAdjustments,
    allowRecipeEdit: limits.allowRecipeEdit,
    requireVoidReason: limits.requireVoidReason,
    sandwichDefaultMarginPercent: toNumber(limits.sandwichDefaultMarginPercent),
    expiryWarningDays: limits.expiryWarningDays,
    defaultOpeningFloat: toNumber(limits.defaultOpeningFloat),
    requireCashCountOnClose: limits.requireCashCountOnClose,
    maxCashDifferenceWithoutNote: toNumber(limits.maxCashDifferenceWithoutNote),
    loginMaxAttempts: limits.loginMaxAttempts,
    loginWindowMinutes: limits.loginWindowMinutes,
    sessionTtlHours: limits.sessionTtlHours,
    reportDefaultDays: limits.reportDefaultDays,
    orderCancelRequiresReason: limits.orderCancelRequiresReason,
    deliveryRequiresAddress: limits.deliveryRequiresAddress,
    pickupDefaultReadyMinutes: limits.pickupDefaultReadyMinutes,
    updatedAt: limits.updatedAt,
  };
}

export async function getSettingsBundle() {
  await ensureSettingsDefaults();

  const [business, limits, prefs, tickets, whatsapp, notifications, brands, paymentMethods, units] =
    await Promise.all([
      prisma.businessProfile.findUniqueOrThrow({ where: { key: SINGLETON_KEY } }),
      prisma.operationalLimits.findUniqueOrThrow({ where: { key: SINGLETON_KEY } }),
      prisma.systemPreferences.findUniqueOrThrow({ where: { key: SINGLETON_KEY } }),
      prisma.ticketTemplate.findMany({ orderBy: { code: "asc" } }),
      prisma.whatsappTemplate.findMany({ orderBy: { code: "asc" } }),
      prisma.notificationRule.findMany({ orderBy: { code: "asc" } }),
      prisma.brand.findMany({ orderBy: { name: "asc" } }),
      prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } }),
      prisma.unit.findMany({ orderBy: { sortOrder: "asc" } }),
    ]);

  return {
    business: {
      id: business.id,
      tradeName: business.tradeName,
      legalName: business.legalName,
      taxId: business.taxId,
      address: business.address,
      city: business.city,
      province: business.province,
      phone: business.phone,
      whatsapp: business.whatsapp,
      email: business.email,
      website: business.website,
      currency: business.currency,
      timezone: business.timezone,
      notes: business.notes,
      updatedAt: business.updatedAt,
    },
    limits: serializeLimits(limits),
    system: {
      dateFormat: prefs.dateFormat,
      numberLocale: prefs.numberLocale,
      themePreference: prefs.themePreference,
      showBrandOnTicket: prefs.showBrandOnTicket,
      enablePwaHints: prefs.enablePwaHints,
      updatedAt: prefs.updatedAt,
    },
    tickets: tickets.map((t) => ({
      id: t.id,
      code: t.code,
      name: t.name,
      headerText: t.headerText,
      footerText: t.footerText,
      customMessage: t.customMessage,
      showLogo: t.showLogo,
      showAddress: t.showAddress,
      showPhone: t.showPhone,
      showWhatsapp: t.showWhatsapp,
      paperWidthMm: t.paperWidthMm,
      copies: t.copies,
      isActive: t.isActive,
      updatedAt: t.updatedAt,
    })),
    whatsapp: whatsapp.map((t) => ({
      id: t.id,
      code: t.code,
      name: t.name,
      body: t.body,
      isActive: t.isActive,
      updatedAt: t.updatedAt,
    })),
    notifications: notifications.map((n) => ({
      id: n.id,
      code: n.code,
      label: NOTIFICATION_RULE_LABELS[n.code as keyof typeof NOTIFICATION_RULE_LABELS] ?? n.code,
      enabled: n.enabled,
      threshold: n.threshold != null ? toNumber(n.threshold) : null,
      notes: n.notes,
      updatedAt: n.updatedAt,
    })),
    brands: brands.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      tagline: b.tagline,
      isActive: b.isActive,
    })),
    paymentMethods: paymentMethods.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      isCash: m.isCash,
      requiresConfirmation: m.requiresConfirmation,
      isActive: m.isActive,
      sortOrder: m.sortOrder,
    })),
    units: units.map((u) => ({
      id: u.id,
      code: u.code,
      name: u.name,
      symbol: u.symbol,
      allowsDecimal: u.allowsDecimal,
      isActive: u.isActive,
      sortOrder: u.sortOrder,
    })),
    meta: {
      secretsNote:
        "DATABASE_URL y las credenciales del servidor viven en variables de entorno y no se editan desde la UI.",
      appVersion: "0.15.0",
    },
  };
}

export async function updateBusinessProfile(
  input: UpdateBusinessProfileInput,
  actorId: string,
  ip?: string | null,
) {
  await ensureSettingsDefaults();
  const updated = await prisma.businessProfile.update({
    where: { key: SINGLETON_KEY },
    data: {
      tradeName: input.tradeName.trim(),
      legalName: emptyToNull(input.legalName),
      taxId: emptyToNull(input.taxId),
      address: emptyToNull(input.address),
      city: emptyToNull(input.city),
      province: emptyToNull(input.province),
      phone: emptyToNull(input.phone),
      whatsapp: emptyToNull(input.whatsapp),
      email: emptyToNull(input.email as string | null | undefined),
      website: emptyToNull(input.website),
      currency: input.currency?.trim() || undefined,
      timezone: input.timezone?.trim() || undefined,
      notes: emptyToNull(input.notes),
      updatedById: actorId,
    },
  });
  await writeAuditLog({
    actorId,
    action: "settings.business.update",
    entityType: "business_profile",
    entityId: updated.id,
    summary: `Actualización perfil negocio: ${updated.tradeName}`,
    ipAddress: ip,
  });
  return updated;
}

export async function updateBrandSettings(
  id: string,
  input: UpdateBrandSettingsInput,
  actorId: string,
  ip?: string | null,
) {
  const brand = await prisma.brand.findUnique({ where: { id } });
  if (!brand) throw new AppError(404, "BRAND_NOT_FOUND", "Marca no encontrada");

  const updated = await prisma.brand.update({
    where: { id },
    data: {
      name: input.name?.trim() || undefined,
      tagline: input.tagline === undefined ? undefined : emptyToNull(input.tagline),
      isActive: input.isActive,
    },
  });
  await writeAuditLog({
    actorId,
    action: "settings.brand.update",
    entityType: "brand",
    entityId: id,
    summary: `Actualización marca ${updated.code}`,
    ipAddress: ip,
  });
  return updated;
}

export async function updateOperationalLimits(
  input: UpdateOperationalLimitsInput,
  actorId: string,
  ip?: string | null,
) {
  await ensureSettingsDefaults();
  const updated = await prisma.operationalLimits.update({
    where: { key: SINGLETON_KEY },
    data: {
      ...input,
      updatedById: actorId,
    },
  });
  await writeAuditLog({
    actorId,
    action: "settings.limits.update",
    entityType: "operational_limits",
    entityId: updated.id,
    summary: "Actualización de límites operativos",
    metadata: {
      maxDiscountPercent: input.maxDiscountPercent,
      loginMaxAttempts: input.loginMaxAttempts,
    },
    ipAddress: ip,
  });
  return updated;
}

export async function updateTicketTemplate(
  code: string,
  input: UpdateTicketTemplateInput,
  actorId: string,
  ip?: string | null,
) {
  await ensureSettingsDefaults();
  const existing = await prisma.ticketTemplate.findUnique({ where: { code } });
  if (!existing) throw new AppError(404, "TICKET_TEMPLATE_NOT_FOUND", "Plantilla no encontrada");

  const updated = await prisma.ticketTemplate.update({
    where: { code },
    data: {
      name: input.name.trim(),
      headerText: emptyToNull(input.headerText),
      footerText: emptyToNull(input.footerText),
      customMessage: emptyToNull(input.customMessage),
      showLogo: input.showLogo,
      showAddress: input.showAddress,
      showPhone: input.showPhone,
      showWhatsapp: input.showWhatsapp,
      paperWidthMm: input.paperWidthMm,
      copies: input.copies,
      isActive: input.isActive,
      updatedById: actorId,
    },
  });
  await writeAuditLog({
    actorId,
    action: "settings.ticket.update",
    entityType: "ticket_template",
    entityId: updated.id,
    summary: `Plantilla ticket ${updated.code}`,
    ipAddress: ip,
  });
  return updated;
}

export async function updateWhatsappTemplate(
  input: UpdateWhatsappTemplateInput,
  actorId: string,
  ip?: string | null,
) {
  await ensureSettingsDefaults();
  const existing = await prisma.whatsappTemplate.findUnique({ where: { code: input.code } });
  if (!existing) throw new AppError(404, "WA_TEMPLATE_NOT_FOUND", "Plantilla no encontrada");

  const updated = await prisma.whatsappTemplate.update({
    where: { code: input.code },
    data: {
      name: input.name.trim(),
      body: input.body.trim(),
      isActive: input.isActive,
      updatedById: actorId,
    },
  });
  await writeAuditLog({
    actorId,
    action: "settings.whatsapp.update",
    entityType: "whatsapp_template",
    entityId: updated.id,
    summary: `Plantilla WhatsApp ${updated.code}`,
    ipAddress: ip,
  });
  return updated;
}

export async function updateNotificationRule(
  input: UpdateNotificationRuleInput,
  actorId: string,
  ip?: string | null,
) {
  await ensureSettingsDefaults();
  const existing = await prisma.notificationRule.findUnique({ where: { code: input.code } });
  if (!existing) throw new AppError(404, "NOTIFICATION_NOT_FOUND", "Regla no encontrada");

  const updated = await prisma.notificationRule.update({
    where: { code: input.code },
    data: {
      enabled: input.enabled,
      threshold: input.threshold === undefined ? undefined : input.threshold,
      notes: input.notes === undefined ? undefined : emptyToNull(input.notes),
      updatedById: actorId,
    },
  });
  await writeAuditLog({
    actorId,
    action: "settings.notification.update",
    entityType: "notification_rule",
    entityId: updated.id,
    summary: `Notificación ${updated.code}: ${updated.enabled ? "on" : "off"}`,
    ipAddress: ip,
  });
  return updated;
}

export async function updateSystemPreferences(
  input: UpdateSystemPreferencesInput,
  actorId: string,
  ip?: string | null,
) {
  await ensureSettingsDefaults();
  const updated = await prisma.systemPreferences.update({
    where: { key: SINGLETON_KEY },
    data: { ...input, updatedById: actorId },
  });
  await writeAuditLog({
    actorId,
    action: "settings.system.update",
    entityType: "system_preferences",
    entityId: updated.id,
    summary: "Actualización preferencias de sistema",
    ipAddress: ip,
  });
  return updated;
}

export async function updatePaymentMethodSettings(
  id: string,
  input: UpdatePaymentMethodSettingsInput,
  actorId: string,
  ip?: string | null,
) {
  const method = await prisma.paymentMethod.findUnique({ where: { id } });
  if (!method) throw new AppError(404, "PAYMENT_METHOD_NOT_FOUND", "Medio de pago no encontrado");
  if (method.code === "CASH" && input.isActive === false) {
    throw new AppError(400, "CASH_REQUIRED", "El efectivo no se puede desactivar");
  }

  const updated = await prisma.paymentMethod.update({
    where: { id },
    data: {
      isActive: input.isActive,
      sortOrder: input.sortOrder,
      requiresConfirmation: input.requiresConfirmation,
    },
  });
  await writeAuditLog({
    actorId,
    action: "settings.payment_method.update",
    entityType: "payment_method",
    entityId: id,
    summary: `Medio ${updated.code}`,
    ipAddress: ip,
  });
  return updated;
}

export function renderWhatsappPreview(
  body: string,
  vars: Partial<Record<string, string>> = {},
) {
  const defaults: Record<string, string> = {
    "{cliente}": "María",
    "{numero_venta}": "V-2026-000001",
    "{fecha}": new Date().toLocaleDateString("es-AR"),
    "{productos}": "2x Pan sandwich",
    "{total}": "$ 1.200,00",
    "{saldo}": "$ 500,00",
    "{estado_pedido}": "Listo",
  };
  return renderTemplate(body, { ...defaults, ...vars });
}
