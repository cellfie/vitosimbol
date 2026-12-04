import { z } from "zod";
import {
  NOTIFICATION_RULE_CODES,
  TICKET_TEMPLATE_CODES,
  WHATSAPP_TEMPLATE_CODES,
} from "../constants/settings.js";

export const updateBusinessProfileSchema = z.object({
  tradeName: z.string().trim().min(2).max(160),
  legalName: z.string().trim().max(160).nullable().optional(),
  taxId: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  province: z.string().trim().max(80).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  whatsapp: z.string().trim().max(40).nullable().optional(),
  email: z
    .union([z.string().trim().email().max(160), z.literal(""), z.null()])
    .optional(),
  website: z.string().trim().max(255).nullable().optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  timezone: z.string().trim().min(3).max(64).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const updateBrandSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  tagline: z.string().trim().max(120).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const updateOperationalLimitsSchema = z.object({
  maxDiscountPercent: z.coerce.number().min(0).max(100),
  maxPriceVariancePercent: z.coerce.number().min(0).max(100),
  allowSalesBelowCost: z.boolean(),
  allowNegativeStock: z.boolean(),
  allowSaleVoid: z.boolean(),
  allowTicketReprint: z.boolean(),
  allowStockAdjustments: z.boolean(),
  allowRecipeEdit: z.boolean(),
  requireVoidReason: z.boolean(),
  sandwichDefaultMarginPercent: z.coerce.number().min(0).max(99.99),
  expiryWarningDays: z.coerce.number().int().min(1).max(365),
  defaultOpeningFloat: z.coerce.number().min(0),
  requireCashCountOnClose: z.boolean(),
  maxCashDifferenceWithoutNote: z.coerce.number().min(0),
  loginMaxAttempts: z.coerce.number().int().min(3).max(50),
  loginWindowMinutes: z.coerce.number().int().min(1).max(1440),
  sessionTtlHours: z.coerce.number().int().min(1).max(168),
  reportDefaultDays: z.coerce.number().int().min(1).max(366),
  orderCancelRequiresReason: z.boolean(),
  deliveryRequiresAddress: z.boolean(),
  pickupDefaultReadyMinutes: z.coerce.number().int().min(0).max(240),
});

export const updateTicketTemplateSchema = z.object({
  code: z.enum(TICKET_TEMPLATE_CODES).optional(),
  name: z.string().trim().min(2).max(80),
  headerText: z.string().trim().max(255).nullable().optional(),
  footerText: z.string().trim().max(255).nullable().optional(),
  customMessage: z.string().trim().max(500).nullable().optional(),
  showLogo: z.boolean(),
  showAddress: z.boolean(),
  showPhone: z.boolean(),
  showWhatsapp: z.boolean(),
  paperWidthMm: z.coerce.number().int().refine((n) => n === 58 || n === 80, {
    message: "Ancho 58 u 80 mm",
  }),
  copies: z.coerce.number().int().min(1).max(5),
  isActive: z.boolean(),
});

export const updateWhatsappTemplateSchema = z.object({
  code: z.enum(WHATSAPP_TEMPLATE_CODES),
  name: z.string().trim().min(2).max(80),
  body: z.string().trim().min(3).max(1000),
  isActive: z.boolean(),
});

export const updateNotificationRuleSchema = z.object({
  code: z.enum(NOTIFICATION_RULE_CODES),
  enabled: z.boolean(),
  threshold: z.coerce.number().min(0).nullable().optional(),
  notes: z.string().trim().max(255).nullable().optional(),
});

export const updateSystemPreferencesSchema = z.object({
  dateFormat: z.enum(["DD/MM/YYYY", "YYYY-MM-DD"]),
  numberLocale: z.enum(["es-AR", "es-ES", "en-US"]),
  themePreference: z.enum(["system", "light"]),
  showBrandOnTicket: z.boolean(),
  enablePwaHints: z.boolean(),
});

export const updatePaymentMethodSettingsSchema = z.object({
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
  requiresConfirmation: z.boolean().optional(),
});

export type UpdateBusinessProfileInput = z.infer<typeof updateBusinessProfileSchema>;
export type UpdateBrandSettingsInput = z.infer<typeof updateBrandSettingsSchema>;
export type UpdateOperationalLimitsInput = z.infer<typeof updateOperationalLimitsSchema>;
export type UpdateTicketTemplateInput = z.infer<typeof updateTicketTemplateSchema>;
export type UpdateWhatsappTemplateInput = z.infer<typeof updateWhatsappTemplateSchema>;
export type UpdateNotificationRuleInput = z.infer<typeof updateNotificationRuleSchema>;
export type UpdateSystemPreferencesInput = z.infer<typeof updateSystemPreferencesSchema>;
export type UpdatePaymentMethodSettingsInput = z.infer<
  typeof updatePaymentMethodSettingsSchema
>;
