import type {
  CreatePurchaseInput,
  CreateSupplierInput,
  SupplierAdjustmentInput,
  SupplierPaymentInput,
  UpdateSupplierInput,
  VoidPurchaseInput,
} from "@cabana/shared";
import { apiGet, apiPatch, apiPost } from "./api";

export type SupplierDto = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  document: string | null;
  notes: string | null;
  currentBalance: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type SupplierLedgerDto = {
  id: string;
  type: string;
  amount: number;
  balanceAfter: number;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  paymentMethod: string | null;
  createdById: string | null;
  createdAt: string;
};

export type SupplierDetailDto = SupplierDto & {
  ledger: SupplierLedgerDto[];
  purchases: Array<{
    id: string;
    number: string;
    status: string;
    total: number;
    createdAt: string;
    receivedAt: string | null;
    itemCount: number;
  }>;
};

export type PurchaseDto = {
  id: string;
  number: string;
  supplierId: string;
  status: string;
  subtotal: number;
  total: number;
  notes: string | null;
  createdById: string;
  receivedAt: string | null;
  receivedById: string | null;
  voidedAt: string | null;
  voidedById: string | null;
  voidReason: string | null;
  createdAt: string;
  supplier: { id: string; code: string; name: string };
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    quantity: number;
    unitCost: number;
    lineTotal: number;
    expiresAt: string | null;
  }>;
};

export type PurchasesListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export function getSuppliers(params?: {
  q?: string;
  status?: "active" | "inactive" | "all";
  includeInactive?: boolean;
  withBalanceOnly?: boolean;
  page?: number;
  limit?: number;
}) {
  const search = new URLSearchParams();
  if (params?.q) search.set("q", params.q);
  if (params?.status) search.set("status", params.status);
  if (params?.includeInactive) search.set("includeInactive", "true");
  if (params?.withBalanceOnly) search.set("withBalanceOnly", "true");
  if (params?.page) search.set("page", String(params.page));
  if (params?.limit) search.set("limit", String(params.limit));
  const suffix = search.toString() ? `?${search}` : "";
  return apiGet<{ data: SupplierDto[]; meta: PurchasesListMeta }>(`/suppliers${suffix}`);
}

export function getSupplier(id: string) {
  return apiGet<{ data: SupplierDetailDto }>(`/suppliers/${id}`);
}

export function createSupplier(input: CreateSupplierInput) {
  return apiPost<{ data: SupplierDto }>("/suppliers", input);
}

export function updateSupplier(id: string, input: UpdateSupplierInput) {
  return apiPatch<{ data: SupplierDto }>(`/suppliers/${id}`, input);
}

export function paySupplier(id: string, input: SupplierPaymentInput) {
  return apiPost<{ data: { ledger: SupplierLedgerDto; balanceAfter: number } }>(
    `/suppliers/${id}/payments`,
    input,
  );
}

export function adjustSupplier(id: string, input: SupplierAdjustmentInput) {
  return apiPost<{ data: { ledger: SupplierLedgerDto; balanceAfter: number } }>(
    `/suppliers/${id}/adjustments`,
    input,
  );
}

export function getPurchases(params?: {
  q?: string;
  page?: number;
  limit?: number;
  status?: string;
  supplierId?: string;
}) {
  const search = new URLSearchParams();
  if (params?.q) search.set("q", params.q);
  if (params?.page) search.set("page", String(params.page));
  if (params?.limit) search.set("limit", String(params.limit));
  if (params?.status) search.set("status", params.status);
  if (params?.supplierId) search.set("supplierId", params.supplierId);
  const suffix = search.toString() ? `?${search}` : "";
  return apiGet<{ data: PurchaseDto[]; meta: PurchasesListMeta }>(`/purchases${suffix}`);
}

export function getPurchase(id: string) {
  return apiGet<{ data: PurchaseDto }>(`/purchases/${id}`);
}

export function createPurchase(input: CreatePurchaseInput) {
  return apiPost<{ data: PurchaseDto }>("/purchases", input);
}

export function receivePurchase(id: string) {
  return apiPost<{ data: PurchaseDto }>(`/purchases/${id}/receive`);
}

export function voidPurchase(id: string, input: VoidPurchaseInput) {
  return apiPost<{ data: PurchaseDto }>(`/purchases/${id}/void`, input);
}
