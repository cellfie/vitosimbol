import { API_URL, apiGet } from "./api";

export type ReportsDashboardDto = {
  timezone: string;
  period: { from: string; to: string; brandId: string | null };
  sales: {
    count: number;
    total: number;
    voidedCount: number;
    byBrand: Array<{ brandId: string; brandName: string; total: number; count: number }>;
    topProducts: Array<{
      productId: string;
      name: string;
      qty: number;
      total: number;
      isSandwich: boolean;
    }>;
    topSandwiches: Array<{
      productId: string;
      name: string;
      qty: number;
      total: number;
      isSandwich: boolean;
    }>;
    daily: Array<{ date: string; total: number; count: number }>;
    byPaymentMethod: Array<{ code: string; name: string; amount: number }>;
  };
  profit: {
    costTotal: number;
    grossProfit: number;
    estimatedNet: number;
    costsComplete: boolean;
    note: string | null;
  } | null;
  inventory: {
    lowStock: Array<{
      productId: string;
      name: string;
      brandName: string;
      quantity: number;
      minStock: number;
      avgUnitCost: number | null;
    }>;
    expiringSoon: Array<{
      productId: string;
      name: string;
      brandName: string;
      remaining: number;
      expiresAt: string | null;
    }>;
    expiryWarningDays?: number;
  };
  settings?: {
    reportDefaultDays: number;
    expiryWarningDays: number;
  };
  cash: {
    open: {
      id: string;
      status: string;
      expectedCash: number;
      openedAt: string;
      register: { id: string; code: string; name: string };
      summary: {
        expectedCash: number;
        expectedDigital?: number;
        cashSales: number;
        digitalSales: number;
        voidedSales: number;
        salesCount: number;
        movementCount: number;
      };
    } | null;
    recentClosed: Array<{
      id: string;
      closedAt: string | null;
      expectedCash: number | null;
      countedCash: number | null;
      difference: number | null;
      expectedDigital: number | null;
      countedDigital: number | null;
      digitalDifference: number | null;
      register: { id: string; code: string; name: string };
    }>;
  };
  receivables: {
    total: number;
    customers: Array<{
      id: string;
      code: string;
      name: string;
      phone: string | null;
      balance: number;
    }>;
  };
  payables: {
    total: number;
    suppliers: Array<{
      id: string;
      code: string;
      name: string;
      phone: string | null;
      balance: number;
    }>;
  };
};

export type ReportLedgerCategory =
  | "all"
  | "sales"
  | "movements"
  | "income"
  | "outflow"
  | "voids";

export type ReportLedgerRowDto = {
  id: string;
  at: string;
  kind: "movement" | "sale";
  category: string;
  badge: string;
  detail: string;
  amount: number;
  amountTone: "in" | "out" | "neutral";
  meta: string;
  filterKeys: ReportLedgerCategory[];
  searchText: string;
  brandIds: string[];
  methodCodes: string[];
  shift: {
    id: string;
    status: string;
    openedAt: string;
    closedAt: string | null;
    registerName: string;
  } | null;
  movementType: string | null;
  saleNumber: string | null;
};

export type ReportLedgerMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  inflow: number;
  outflow: number;
  net: number;
};

export function getReportsDashboard(params: {
  from: string;
  to: string;
  brandId?: string;
}) {
  const qs = new URLSearchParams();
  qs.set("from", params.from);
  qs.set("to", params.to);
  if (params.brandId) qs.set("brandId", params.brandId);
  return apiGet<{ data: ReportsDashboardDto }>(`/reports/dashboard?${qs}`);
}

export function getReportsLedger(params: {
  from: string;
  to: string;
  brandId?: string;
  page?: number;
  limit?: number;
  category?: ReportLedgerCategory;
  q?: string;
  movementType?: string;
}) {
  const qs = new URLSearchParams();
  qs.set("from", params.from);
  qs.set("to", params.to);
  if (params.brandId) qs.set("brandId", params.brandId);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.category) qs.set("category", params.category);
  if (params.q) qs.set("q", params.q);
  if (params.movementType) qs.set("movementType", params.movementType);
  return apiGet<{ data: ReportLedgerRowDto[]; meta: ReportLedgerMeta }>(
    `/reports/ledger?${qs}`,
  );
}

export async function downloadReportCsv(params: {
  kind: string;
  from: string;
  to: string;
  brandId?: string;
}) {
  const qs = new URLSearchParams();
  qs.set("kind", params.kind);
  qs.set("from", params.from);
  qs.set("to", params.to);
  if (params.brandId) qs.set("brandId", params.brandId);

  const response = await fetch(`${API_URL}/reports/export?${qs}`, {
    credentials: "include",
    headers: { Accept: "text/csv" },
  });
  if (!response.ok) {
    throw new Error("No se pudo exportar el reporte");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `reporte-${params.kind}-${params.from}_${params.to}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
