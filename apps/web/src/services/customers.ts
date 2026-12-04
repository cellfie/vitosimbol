import type {
  CreateCustomerInput,
  CustomerAdjustmentInput,
  CustomerPaymentInput,
  UpdateCustomerInput,
} from "@cabana/shared";
import { apiGet, apiPatch, apiPost } from "./api";

export type CustomerDto = {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  document: string | null;
  notes: string | null;
  creditEnabled: boolean;
  creditLimit: number | null;
  currentBalance: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CustomerLedgerDto = {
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

export type CustomerDetailDto = CustomerDto & {
  ledger: CustomerLedgerDto[];
  sales: Array<{
    id: string;
    number: string;
    total: number;
    status: string;
    createdAt: string;
    customerName: string | null;
  }>;
};

export type CustomersListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export function getCustomers(params?: {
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
  return apiGet<{ data: CustomerDto[]; meta: CustomersListMeta }>(`/customers${suffix}`);
}

export function getCustomer(id: string) {
  return apiGet<{ data: CustomerDetailDto }>(`/customers/${id}`);
}

export function createCustomer(input: CreateCustomerInput) {
  return apiPost<{ data: CustomerDto }>("/customers", input);
}

export function updateCustomer(id: string, input: UpdateCustomerInput) {
  return apiPatch<{ data: CustomerDto }>(`/customers/${id}`, input);
}

export function payCustomer(id: string, input: CustomerPaymentInput) {
  return apiPost<{ data: { ledger: CustomerLedgerDto; balanceAfter: number } }>(
    `/customers/${id}/payments`,
    input,
  );
}

export function adjustCustomer(id: string, input: CustomerAdjustmentInput) {
  return apiPost<{ data: { ledger: CustomerLedgerDto; balanceAfter: number } }>(
    `/customers/${id}/adjustments`,
    input,
  );
}

export type WhatsappComposeDto = {
  templateCode: string;
  templateName: string;
  phone: string | null;
  phoneDigits: string | null;
  message: string;
  waUrl: string | null;
  missingPhone: boolean;
};

export function composeCustomerWhatsapp(
  id: string,
  input?: { phone?: string; templateCode?: "DEBT" | "THANKS" },
) {
  return apiPost<{ data: WhatsappComposeDto }>(`/customers/${id}/whatsapp`, input ?? {});
}
