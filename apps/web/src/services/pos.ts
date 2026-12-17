import type {
  AddSalePaymentInput,
  CreatePosSaleInput,
  OpenCashShiftInput,
  UpdateFulfillmentInput,
  UpdateSaleDetailsInput,
  VoidPosSaleInput,
  VoidSalePaymentInput,
} from "@cabana/shared";
import { apiGet, apiPatch, apiPost } from "./api";

export type PosCatalogItem = {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  salePrice: number;
  unitSalePrice: number | null;
  brand: { id: string; code: string; name: string };
  category: { id: string; name: string } | null;
  baseUnit: {
    id: string;
    code: string;
    symbol: string;
    name: string;
    allowsDecimal: boolean;
  };
  dualMode: boolean;
  unitWeight: number | null;
  intactUnits: number;
  openedStock: number;
  stock: number;
  /** Porciones armables según stock de ingredientes (solo sándwiches). */
  availablePortions?: number | null;
  isSandwich: boolean;
  sandwichRecipe: {
    id: string;
    name: string;
    finalPrice: number;
    isActive: boolean;
    ingredients?: Array<{
      ingredientId: string;
      name: string;
      quantity: number;
      layerLabel: string | null;
      salePrice: number;
      unitLabel: string;
      allowsDecimal: boolean;
      stock: number;
    }>;
  } | null;
};

export type PaymentMethodDto = {
  id: string;
  code: string;
  name: string;
  isCash: boolean;
  requiresConfirmation: boolean;
  sortOrder: number;
};

export type CashShiftDto = {
  id: string;
  status: string;
  openingFloat: number;
  openedAt: string;
  notes: string | null;
  register: { id: string; code: string; name: string };
};

export type SaleDto = {
  id: string;
  number: string;
  cashShiftId: string | null;
  saleKind: "COUNTER" | "ORDER";
  channel: "PICKUP" | "DELIVERY" | null;
  fulfillmentStatus: "PENDING" | "PREPARING" | "READY" | "DELIVERED" | "CANCELLED" | null;
  paymentStatus: "UNPAID" | "PARTIAL" | "PAID";
  status: "OPEN" | "COMPLETED" | "VOIDED";
  phone: string | null;
  address: string | null;
  subtotal: number;
  discountAmount: number;
  surchargeAmount?: number;
  total: number;
  costTotal?: number;
  paidAmount?: number;
  balanceDue?: number;
  customerId: string | null;
  customerName: string | null;
  notes: string | null;
  createdAt: string;
  voidReason: string | null;
  inventoryCommittedAt?: string | null;
  items: Array<{
    id: string;
    productName: string;
    brandName: string;
    quantity: number;
    unitLabel: string;
    unitPrice: number;
    lineTotal: number;
    itemType: string;
    sandwichMode: string | null;
    notes?: string | null;
    modifiers?: Array<{
      id: string;
      kind: string;
      ingredientId: string | null;
      ingredientName: string;
      quantity: number;
      unitLabel: string;
      unitPrice: number;
      lineTotal: number;
      notes?: string | null;
    }>;
  }>;
  payments: Array<{
    id: string;
    amount: number;
    tenderedAmount: number | null;
    changeAmount: number | null;
    status: string;
    notes?: string | null;
    paymentMethod: { id: string; code: string; name: string; isCash: boolean };
  }>;
};

export type TicketDto = {
  businessName: string;
  legalName?: string | null;
  ticketType: string;
  headerText?: string | null;
  footerText?: string | null;
  customMessage?: string | null;
  showBrandOnTicket?: boolean;
  showAddress?: boolean;
  showPhone?: boolean;
  showWhatsapp?: boolean;
  address?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  paperWidthMm?: number;
  copies?: number;
  allowTicketReprint?: boolean;
  number: string;
  createdAt: string;
  customerName: string | null;
  customerPhone?: string | null;
  status: string;
  lines: Array<{
    name: string;
    qty: number;
    unit: string;
    unitPrice: number;
    total: number;
    detail?: string | null;
  }>;
  subtotal: number;
  discountAmount: number;
  surchargeAmount?: number;
  total: number;
  payments: Array<{
    method: string;
    amount: number;
    change: number | null;
    status: string;
    notes?: string | null;
  }>;
  notes: string | null;
  footer: string;
};

export type WhatsappComposeDto = {
  templateCode: string;
  templateName: string;
  phone: string | null;
  phoneDigits: string | null;
  message: string;
  waUrl: string | null;
  missingPhone: boolean;
};

export function getPosCatalog(params?: {
  q?: string;
  brandId?: string;
  categoryId?: string;
  sandwichesOnly?: boolean;
}) {
  const qs = new URLSearchParams();
  if (params?.q) qs.set("q", params.q);
  if (params?.brandId) qs.set("brandId", params.brandId);
  if (params?.categoryId) qs.set("categoryId", params.categoryId);
  if (params?.sandwichesOnly) qs.set("sandwichesOnly", "true");
  const suffix = qs.toString() ? `?${qs}` : "";
  return apiGet<{ data: PosCatalogItem[] }>(`/pos/catalog${suffix}`);
}

export function getPaymentMethods() {
  return apiGet<{ data: PaymentMethodDto[] }>("/pos/payment-methods");
}

export function getOpenShift() {
  return apiGet<{ data: CashShiftDto | null }>("/pos/shift");
}

export function openCashShift(input: OpenCashShiftInput) {
  return apiPost<{ data: CashShiftDto }>("/pos/shift/open", input);
}

export function createPosSale(input: CreatePosSaleInput) {
  return apiPost<{ data: SaleDto }>("/pos/sales", input);
}

export type PosSalesMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export function getPosSales(params?: {
  page?: number;
  limit?: number;
  status?: string;
  saleKind?: string;
  fulfillmentStatus?: string;
  paymentStatus?: string;
  cashShiftId?: string;
  q?: string;
}) {
  const qs = new URLSearchParams();
  if (params?.page) qs.set("page", String(params.page));
  if (params?.limit) qs.set("limit", String(params.limit));
  if (params?.status) qs.set("status", params.status);
  if (params?.saleKind) qs.set("saleKind", params.saleKind);
  if (params?.fulfillmentStatus) qs.set("fulfillmentStatus", params.fulfillmentStatus);
  if (params?.paymentStatus) qs.set("paymentStatus", params.paymentStatus);
  if (params?.cashShiftId) qs.set("cashShiftId", params.cashShiftId);
  if (params?.q) qs.set("q", params.q);
  const suffix = qs.toString() ? `?${qs}` : "";
  return apiGet<{ data: SaleDto[]; meta: PosSalesMeta }>(`/pos/sales${suffix}`);
}

export function getPosSale(id: string) {
  return apiGet<{ data: SaleDto }>(`/pos/sales/${id}`);
}

export function addSalePayment(id: string, input: AddSalePaymentInput) {
  return apiPost<{ data: SaleDto }>(`/pos/sales/${id}/payments`, input);
}

export function voidSalePayment(
  saleId: string,
  paymentId: string,
  input: VoidSalePaymentInput = {},
) {
  return apiPost<{ data: SaleDto }>(
    `/pos/sales/${saleId}/payments/${paymentId}/void`,
    input,
  );
}

export function updateSaleFulfillment(id: string, input: UpdateFulfillmentInput) {
  return apiPatch<{ data: SaleDto }>(`/pos/sales/${id}/fulfillment`, input);
}

export function updateSaleDetails(id: string, input: UpdateSaleDetailsInput) {
  return apiPatch<{ data: SaleDto }>(`/pos/sales/${id}`, input);
}

export function voidPosSale(id: string, input: VoidPosSaleInput) {
  return apiPost<{ data: SaleDto }>(`/pos/sales/${id}/void`, input);
}

export function getSaleTicket(id: string) {
  return apiGet<{ data: TicketDto }>(`/pos/sales/${id}/ticket`);
}

export function composeSaleWhatsapp(id: string, input?: { phone?: string }) {
  return apiPost<{ data: WhatsappComposeDto }>(`/pos/sales/${id}/whatsapp`, input ?? {});
}
