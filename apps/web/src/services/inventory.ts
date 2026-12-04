import type {
  CloseIntactUnitInput,
  OpenIntactUnitInput,
  StockAdjustmentInput,
  StockEntryInput,
  StockWasteInput,
} from "@cabana/shared";
import { apiGet, apiPost } from "./api";

export type InventoryBalanceDto = {
  productId: string;
  quantity: number;
  intactUnits: number;
  totalKg: number;
  dualMode: boolean;
  unitWeight: number | null;
  avgUnitCost?: number;
  inventoryValue?: number;
  minStock: number;
  lowStock: boolean;
  negativeStock: boolean;
  trackExpiry: boolean;
  product: {
    id: string;
    name: string;
    sku: string | null;
    barcode: string | null;
    brand: { id: string; code: string; name: string };
    baseUnit: { id: string; code: string; symbol: string; name: string };
    dualMode?: boolean;
    unitWeight?: number | null;
  };
  updatedAt: string;
};

export type InventoryMovementDto = {
  id: string;
  productId: string;
  product: {
    id: string;
    name: string;
    sku: string | null;
    dualMode?: boolean;
    brand: { code: string; name: string };
    baseUnit?: {
      id: string;
      code: string;
      symbol: string;
      name: string;
      allowsDecimal?: boolean;
    };
  };
  type: string;
  quantityChange: number;
  unitCost?: number;
  balanceAfter: number;
  avgCostAfter?: number;
  reason: string;
  createdAt: string;
};

export type InventoryLotDto = {
  id: string;
  productId: string;
  product: {
    id: string;
    name: string;
    brand: { code: string; name: string };
    baseUnit: { symbol: string };
  };
  quantity: number;
  remaining: number;
  expiresAt: string | null;
  createdAt: string;
};

export function getInventoryBalances(params?: {
  brandId?: string;
  q?: string;
  lowStockOnly?: boolean;
  includeZero?: boolean;
  includeInactive?: boolean;
}) {
  const search = new URLSearchParams();
  if (params?.brandId) search.set("brandId", params.brandId);
  if (params?.q) search.set("q", params.q);
  if (params?.lowStockOnly) search.set("lowStockOnly", "true");
  if (params?.includeZero) search.set("includeZero", "true");
  if (params?.includeInactive) search.set("includeInactive", "true");
  const qs = search.toString();
  return apiGet<{ data: InventoryBalanceDto[] }>(`/inventory/balances${qs ? `?${qs}` : ""}`);
}

export type InventoryMovementsMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export function getInventoryMovements(params?: {
  productId?: string;
  limit?: number;
  page?: number;
}) {
  const search = new URLSearchParams();
  if (params?.productId) search.set("productId", params.productId);
  if (params?.limit) search.set("limit", String(params.limit));
  if (params?.page) search.set("page", String(params.page));
  const qs = search.toString();
  return apiGet<{ data: InventoryMovementDto[]; meta?: InventoryMovementsMeta }>(
    `/inventory/movements${qs ? `?${qs}` : ""}`,
  );
}

export function getInventoryLots(params?: { productId?: string; expiringWithinDays?: number }) {
  const search = new URLSearchParams();
  if (params?.productId) search.set("productId", params.productId);
  if (params?.expiringWithinDays != null) {
    search.set("expiringWithinDays", String(params.expiringWithinDays));
  }
  const qs = search.toString();
  return apiGet<{ data: InventoryLotDto[] }>(`/inventory/lots${qs ? `?${qs}` : ""}`);
}

export function createInventoryEntry(input: StockEntryInput) {
  return apiPost<{ data: unknown }>("/inventory/entries", input);
}

export function createInventoryAdjustment(input: StockAdjustmentInput) {
  return apiPost<{ data: unknown }>("/inventory/adjustments", input);
}

export function createInventoryWaste(input: StockWasteInput) {
  return apiPost<{ data: unknown }>("/inventory/waste", input);
}

export function openInventoryUnit(input: OpenIntactUnitInput) {
  return apiPost<{ data: unknown }>("/inventory/open-unit", input);
}

export function closeInventoryUnit(input: CloseIntactUnitInput) {
  return apiPost<{ data: unknown }>("/inventory/close-unit", input);
}
