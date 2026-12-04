import type {
  CashCountInput,
  CloseCashShiftInput,
  CreateCashMovementInput,
  OpenCashShiftInput,
} from "@cabana/shared";
import { apiGet, apiPost } from "./api";

export type CashMovementDto = {
  id: string;
  type: string;
  amount: number;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  createdById: string | null;
  createdAt: string;
};

export type CashCountDto = {
  id: string;
  kind: string;
  expectedCash: number;
  countedCash: number;
  difference: number;
  notes: string | null;
  createdById?: string | null;
  createdAt: string;
};

export type CashPaymentMethodBreakdown = {
  code: string;
  name: string;
  isCash: boolean;
  amount: number;
  paymentsCount: number;
};

export type CashBrandBreakdown = {
  brandId: string;
  brandName: string;
  amount: number;
  paidAllocated: number;
  itemsCount: number;
};

export type CashBrandMethodBreakdown = {
  brandId: string;
  brandName: string;
  methodCode: string;
  methodName: string;
  isCash: boolean;
  amount: number;
};

export type CashShiftDetailDto = {
  id: string;
  status: string;
  openingFloat: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  expectedDigital: number;
  countedDigital: number | null;
  digitalDifference: number | null;
  openedAt: string;
  closedAt: string | null;
  openedById: string;
  closedById: string | null;
  notes: string | null;
  closingNotes: string | null;
  register: { id: string; code: string; name: string };
  summary: {
    expectedCash: number;
    expectedDigital: number;
    cashSales: number;
    digitalSales: number;
    pendingPayments?: number;
    paidTotal?: number;
    voidedSales: number;
    salesCount: number;
    completedSalesCount?: number;
    movementCount: number;
    openOrdersCount?: number;
    openSalesCount?: number;
  };
  paymentsByMethod?: CashPaymentMethodBreakdown[];
  salesByBrand?: CashBrandBreakdown[];
  paymentsByBrandMethod?: CashBrandMethodBreakdown[];
  openOrders?: Array<{
    id: string;
    number: string;
    customerName: string | null;
    fulfillmentStatus: string | null;
    paymentStatus: string;
    total: number;
    createdAt: string;
  }>;
  movements: CashMovementDto[];
  counts: CashCountDto[];
  sales: Array<{
    id: string;
    number: string;
    total: number;
    status: string;
    saleKind?: string;
    fulfillmentStatus?: string | null;
    paymentStatus?: string;
    customerName?: string | null;
    createdAt: string;
    brands?: Array<{ brandId: string; brandName: string }>;
    payments: Array<{
      amount: number;
      status: string;
      method: { code: string; name: string; isCash: boolean };
    }>;
  }>;
};

export type CashShiftListItemDto = {
  id: string;
  status: string;
  openingFloat: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  expectedDigital: number | null;
  countedDigital: number | null;
  digitalDifference: number | null;
  openedAt: string;
  closedAt: string | null;
  openedById: string;
  closedById: string | null;
  notes: string | null;
  closingNotes: string | null;
  register: { id: string; code: string; name: string };
  salesCount: number;
  movementCount: number;
};

export function getOpenCashShift() {
  return apiGet<{ data: CashShiftDetailDto | null }>("/cash/shift");
}

export type CashShiftsMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export function getCashShifts(params?: {
  page?: number;
  limit?: number;
  status?: string;
}) {
  const search = new URLSearchParams();
  if (params?.page) search.set("page", String(params.page));
  if (params?.limit) search.set("limit", String(params.limit));
  if (params?.status) search.set("status", params.status);
  const suffix = search.toString() ? `?${search}` : "";
  return apiGet<{ data: CashShiftListItemDto[]; meta: CashShiftsMeta }>(
    `/cash/shifts${suffix}`,
  );
}

export function getCashShift(id: string) {
  return apiGet<{ data: CashShiftDetailDto }>(`/cash/shifts/${id}`);
}

export function openCashShift(input: OpenCashShiftInput) {
  return apiPost<{ data: CashShiftDetailDto }>("/cash/shift/open", input);
}

export function createCashMovement(input: CreateCashMovementInput) {
  return apiPost<{ data: CashMovementDto }>("/cash/movements", input);
}

export function createCashCount(input: CashCountInput) {
  return apiPost<{ data: CashCountDto }>("/cash/count", input);
}

export function closeCashShift(input: CloseCashShiftInput) {
  return apiPost<{ data: CashShiftDetailDto }>("/cash/shift/close", input);
}
