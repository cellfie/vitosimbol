import { apiGet, apiPatch, apiPost } from "./api";

export type SettingsBundleDto = {
  business: {
    id: string;
    tradeName: string;
    legalName: string | null;
    taxId: string | null;
    address: string | null;
    city: string | null;
    province: string | null;
    phone: string | null;
    whatsapp: string | null;
    email: string | null;
    website: string | null;
    currency: string;
    timezone: string;
    notes: string | null;
    updatedAt: string;
  };
  limits: {
    maxDiscountPercent: number;
    maxPriceVariancePercent: number;
    allowSalesBelowCost: boolean;
    allowNegativeStock: boolean;
    allowSaleVoid: boolean;
    allowTicketReprint: boolean;
    allowStockAdjustments: boolean;
    allowRecipeEdit: boolean;
    requireVoidReason: boolean;
    sandwichDefaultMarginPercent: number;
    expiryWarningDays: number;
    defaultOpeningFloat: number;
    requireCashCountOnClose: boolean;
    maxCashDifferenceWithoutNote: number;
    loginMaxAttempts: number;
    loginWindowMinutes: number;
    sessionTtlHours: number;
    reportDefaultDays: number;
    orderCancelRequiresReason: boolean;
    deliveryRequiresAddress: boolean;
    pickupDefaultReadyMinutes: number;
    updatedAt: string;
  };
  system: {
    dateFormat: string;
    numberLocale: string;
    themePreference: string;
    showBrandOnTicket: boolean;
    enablePwaHints: boolean;
    updatedAt: string;
  };
  tickets: Array<{
    id: string;
    code: string;
    name: string;
    headerText: string | null;
    footerText: string | null;
    customMessage: string | null;
    showLogo: boolean;
    showAddress: boolean;
    showPhone: boolean;
    showWhatsapp: boolean;
    paperWidthMm: number;
    copies: number;
    isActive: boolean;
    updatedAt: string;
  }>;
  whatsapp: Array<{
    id: string;
    code: string;
    name: string;
    body: string;
    isActive: boolean;
    updatedAt: string;
  }>;
  notifications: Array<{
    id: string;
    code: string;
    label: string;
    enabled: boolean;
    threshold: number | null;
    notes: string | null;
    updatedAt: string;
  }>;
  brands: Array<{
    id: string;
    code: string;
    name: string;
    tagline: string | null;
    isActive: boolean;
  }>;
  paymentMethods: Array<{
    id: string;
    code: string;
    name: string;
    isCash: boolean;
    requiresConfirmation: boolean;
    isActive: boolean;
    sortOrder: number;
  }>;
  units: Array<{
    id: string;
    code: string;
    name: string;
    symbol: string;
    allowsDecimal: boolean;
    isActive: boolean;
    sortOrder: number;
  }>;
  meta: {
    secretsNote: string;
    appVersion: string;
  };
};

export type AuditLogDto = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  createdAt: string;
  actor: { id: string; username: string; fullName: string } | null;
};

export function getSettings() {
  return apiGet<{ data: SettingsBundleDto }>("/settings");
}

export function updateBusiness(input: Record<string, unknown>) {
  return apiPatch<{ data: SettingsBundleDto }>("/settings/business", input);
}

export function updateBrand(id: string, input: Record<string, unknown>) {
  return apiPatch<{ data: SettingsBundleDto }>(`/settings/brands/${id}`, input);
}

export function updateLimits(input: Record<string, unknown>) {
  return apiPatch<{ data: SettingsBundleDto }>("/settings/limits", input);
}

export function updateTicket(code: string, input: Record<string, unknown>) {
  return apiPatch<{ data: SettingsBundleDto }>(`/settings/tickets/${code}`, input);
}

export function updateWhatsapp(input: Record<string, unknown>) {
  return apiPatch<{ data: SettingsBundleDto }>("/settings/whatsapp", input);
}

export function previewWhatsapp(body: string) {
  return apiPost<{ data: { preview: string } }>("/settings/whatsapp/preview", { body });
}

export function updateNotification(input: Record<string, unknown>) {
  return apiPatch<{ data: SettingsBundleDto }>("/settings/notifications", input);
}

export function updateSystem(input: Record<string, unknown>) {
  return apiPatch<{ data: SettingsBundleDto }>("/settings/system", input);
}

export function updatePaymentMethod(id: string, input: Record<string, unknown>) {
  return apiPatch<{ data: SettingsBundleDto }>(`/settings/payment-methods/${id}`, input);
}

export function getSettingsAudit(limit = 50) {
  return apiGet<{ data: AuditLogDto[] }>(`/settings/audit?limit=${limit}`);
}
