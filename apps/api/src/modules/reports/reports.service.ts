import type {
  ReportExportKind,
  ReportLedgerInput,
  ReportRangeInput,
} from "@cabana/shared";
import {
  BUSINESS_TIMEZONE,
  CASH_MOVEMENT_LABELS,
  FULFILLMENT_STATUS_LABELS,
  MANUAL_CASH_MOVEMENT_TYPES,
  SALE_KIND_LABELS,
  SALE_PAYMENT_STATUS_LABELS,
  roundMoney,
  type CashMovementType,
  type FulfillmentStatus,
  type ReportLedgerCategory,
  type SaleKind,
  type SalePaymentStatus,
} from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { toNumber } from "../catalog/catalog.utils.js";
import { getOpenShift, getShiftById, summarizeShift } from "../cash/cash.service.js";

const TZ_OFFSET = "-03:00"; // America/Argentina/Tucuman (sin DST)

export function parseRange(input: ReportRangeInput) {
  const from = new Date(`${input.from}T00:00:00${TZ_OFFSET}`);
  const to = new Date(`${input.to}T23:59:59.999${TZ_OFFSET}`);
  return { from, to, fromStr: input.from, toStr: input.to, brandId: input.brandId };
}

function dateKey(d: Date) {
  // YYYY-MM-DD en zona local del negocio (UTC-3)
  const local = new Date(d.getTime() - 3 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

export async function getReportsDashboard(input: ReportRangeInput, includeSensitive: boolean) {
  const { from, to, fromStr, toStr, brandId } = parseRange(input);

  const sales = await prisma.sale.findMany({
    where: {
      createdAt: { gte: from, lte: to },
      status: "COMPLETED",
    },
    include: {
      items: true,
      payments: {
        include: { paymentMethod: { select: { code: true, name: true, isCash: true } } },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const voidedCount = await prisma.sale.count({
    where: {
      createdAt: { gte: from, lte: to },
      status: "VOIDED",
    },
  });

  const filteredSales = brandId
    ? sales.filter((s) => s.items.some((i) => i.brandId === brandId))
    : sales;

  let salesTotal = 0;
  let costTotal = 0;
  let costsComplete = true;
  const byBrand = new Map<string, { brandId: string; brandName: string; total: number; count: number }>();
  const productMap = new Map<
    string,
    { productId: string; name: string; qty: number; total: number; isSandwich: boolean }
  >();
  const dailyMap = new Map<string, { date: string; total: number; count: number }>();
  const paymentMap = new Map<string, { code: string; name: string; amount: number }>();

  for (const sale of filteredSales) {
    const saleItems = brandId ? sale.items.filter((i) => i.brandId === brandId) : sale.items;
    // Si filtramos por marca, el total de la venta se prorratea por ítems de esa marca
    const itemsTotal = roundMoney(saleItems.reduce((s, i) => s + toNumber(i.lineTotal), 0));
    const itemsCost = roundMoney(saleItems.reduce((s, i) => s + toNumber(i.lineCost), 0));
    const fullSaleTotal = toNumber(sale.total);
    const ratio = fullSaleTotal > 0 ? itemsTotal / fullSaleTotal : 1;
    const attributedTotal = brandId ? itemsTotal : fullSaleTotal;
    const attributedCost = brandId ? itemsCost : toNumber(sale.costTotal);

    salesTotal = roundMoney(salesTotal + attributedTotal);
    costTotal = roundMoney(costTotal + attributedCost);
    if (attributedCost <= 0 && attributedTotal > 0) costsComplete = false;

    const day = dateKey(sale.createdAt);
    const dayRow = dailyMap.get(day) ?? { date: day, total: 0, count: 0 };
    dayRow.total = roundMoney(dayRow.total + attributedTotal);
    dayRow.count += 1;
    dailyMap.set(day, dayRow);

    for (const item of saleItems) {
      const brandKey = item.brandId;
      const brandRow = byBrand.get(brandKey) ?? {
        brandId: item.brandId,
        brandName: item.brandName,
        total: 0,
        count: 0,
      };
      brandRow.total = roundMoney(brandRow.total + toNumber(item.lineTotal));
      brandRow.count += 1;
      byBrand.set(brandKey, brandRow);

      const isSandwich = item.itemType.startsWith("SANDWICH");
      const pKey = `${item.productId}:${isSandwich ? "S" : "P"}`;
      const pRow = productMap.get(pKey) ?? {
        productId: item.productId,
        name: item.productName,
        qty: 0,
        total: 0,
        isSandwich,
      };
      pRow.qty = roundMoney(pRow.qty + toNumber(item.quantity));
      pRow.total = roundMoney(pRow.total + toNumber(item.lineTotal));
      productMap.set(pKey, pRow);
    }

    if (!brandId) {
      for (const pay of sale.payments) {
        const code = pay.paymentMethod.code;
        const row = paymentMap.get(code) ?? {
          code,
          name: pay.paymentMethod.name,
          amount: 0,
        };
        row.amount = roundMoney(row.amount + toNumber(pay.amount));
        paymentMap.set(code, row);
      }
    } else {
      // pago atribuido proporcionalmente
      for (const pay of sale.payments) {
        const code = pay.paymentMethod.code;
        const row = paymentMap.get(code) ?? {
          code,
          name: pay.paymentMethod.name,
          amount: 0,
        };
        row.amount = roundMoney(row.amount + toNumber(pay.amount) * ratio);
        paymentMap.set(code, row);
      }
    }
  }

  const products = [...productMap.values()].sort((a, b) => b.qty - a.qty);
  const topProducts = products.filter((p) => !p.isSandwich).slice(0, 10);
  const topSandwiches = products.filter((p) => p.isSandwich).slice(0, 10);

  const balances = await prisma.inventoryBalance.findMany({
    include: {
      product: {
        select: {
          id: true,
          name: true,
          minStock: true,
          isActive: true,
          brand: { select: { id: true, name: true, code: true } },
        },
      },
    },
  });

  const lowStock = balances
    .filter((b) => {
      if (!b.product.isActive) return false;
      if (brandId && b.product.brand.id !== brandId) return false;
      const qty = toNumber(b.quantity);
      const min = toNumber(b.product.minStock);
      return qty <= min;
    })
    .map((b) => ({
      productId: b.product.id,
      name: b.product.name,
      brandName: b.product.brand.name,
      quantity: toNumber(b.quantity),
      minStock: toNumber(b.product.minStock),
      avgUnitCost: includeSensitive ? toNumber(b.avgUnitCost) : null,
    }))
    .sort((a, b) => a.quantity - b.quantity)
    .slice(0, 50);

  const { getOperationalLimits } = await import("../settings/settings.service.js");
  const limits = await getOperationalLimits();
  const warningDays = limits.expiryWarningDays || 14;
  const soon = new Date();
  soon.setDate(soon.getDate() + warningDays);
  const lots = await prisma.inventoryLot.findMany({
    where: {
      remaining: { gt: 0 },
      expiresAt: { not: null, lte: soon },
      ...(brandId ? { product: { brandId } } : {}),
    },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          brand: { select: { name: true } },
        },
      },
    },
    orderBy: { expiresAt: "asc" },
    take: 50,
  });

  const expiringSoon = lots.map((lot) => ({
    productId: lot.product.id,
    name: lot.product.name,
    brandName: lot.product.brand.name,
    remaining: toNumber(lot.remaining),
    expiresAt: lot.expiresAt,
  }));

  const openShift = await getOpenShift();
  const openSummary = openShift ? summarizeShift(await getShiftById(openShift.id)) : null;

  const recentClosedIds = await prisma.cashShift.findMany({
    where: { status: "CLOSED" },
    orderBy: { closedAt: "desc" },
    take: 5,
    select: { id: true },
  });
  const recentClosed = [];
  for (const row of recentClosedIds) {
    recentClosed.push(summarizeShift(await getShiftById(row.id)));
  }

  const customers = await prisma.customer.findMany({
    where: { currentBalance: { gt: 0 }, isActive: true },
    orderBy: { currentBalance: "desc" },
    take: 50,
    select: {
      id: true,
      code: true,
      name: true,
      currentBalance: true,
      phone: true,
    },
  });
  const receivablesTotal = roundMoney(
    customers.reduce((s, c) => s + toNumber(c.currentBalance), 0),
  );

  const suppliers = await prisma.supplier.findMany({
    where: { currentBalance: { gt: 0 }, isActive: true },
    orderBy: { currentBalance: "desc" },
    take: 50,
    select: {
      id: true,
      code: true,
      name: true,
      currentBalance: true,
      phone: true,
    },
  });
  const payablesTotal = roundMoney(
    suppliers.reduce((s, c) => s + toNumber(c.currentBalance), 0),
  );

  const grossProfit = roundMoney(salesTotal - costTotal);

  return {
    timezone: BUSINESS_TIMEZONE,
    period: { from: fromStr, to: toStr, brandId: brandId ?? null },
    sales: {
      count: filteredSales.length,
      total: salesTotal,
      voidedCount,
      byBrand: [...byBrand.values()].sort((a, b) => b.total - a.total),
      topProducts,
      topSandwiches,
      daily: [...dailyMap.values()],
      byPaymentMethod: [...paymentMap.values()].sort((a, b) => b.amount - a.amount),
    },
    profit: includeSensitive
      ? {
          costTotal,
          grossProfit,
          estimatedNet: grossProfit,
          costsComplete,
          note: costsComplete
            ? null
            : "Hay ventas sin costo registrado; la ganancia puede estar incompleta",
        }
      : null,
    inventory: {
      lowStock,
      expiringSoon,
      expiryWarningDays: warningDays,
    },
    settings: {
      reportDefaultDays: limits.reportDefaultDays,
      expiryWarningDays: warningDays,
    },
    cash: {
      open: openSummary
        ? {
            id: openSummary.id,
            status: openSummary.status,
            expectedCash: openSummary.expectedCash,
            openedAt: openSummary.openedAt,
            register: openSummary.register,
            summary: openSummary.summary,
          }
        : null,
      recentClosed: recentClosed.map((summary) => ({
        id: summary.id,
        closedAt: summary.closedAt,
        expectedCash: summary.expectedCash,
        countedCash: summary.countedCash,
        difference: summary.difference,
        expectedDigital: summary.expectedDigital,
        countedDigital: summary.countedDigital,
        digitalDifference: summary.digitalDifference,
        register: summary.register,
      })),
    },
    receivables: {
      total: receivablesTotal,
      customers: customers.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        phone: c.phone,
        balance: toNumber(c.currentBalance),
      })),
    },
    payables: {
      total: payablesTotal,
      suppliers: suppliers.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        phone: s.phone,
        balance: toNumber(s.currentBalance),
      })),
    },
  };
}

function csvEscape(value: string | number | null | undefined) {
  const raw = value == null ? "" : String(value);
  if (/[",\n;]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}

type LedgerRow = {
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

function saleStatusLabel(sale: {
  status: string;
  saleKind: string | null;
  fulfillmentStatus: string | null;
}) {
  if (sale.status === "VOIDED") return "Anulada";
  if (sale.saleKind === "ORDER" && sale.fulfillmentStatus) {
    return (
      FULFILLMENT_STATUS_LABELS[sale.fulfillmentStatus as FulfillmentStatus] ??
      sale.fulfillmentStatus
    );
  }
  if (sale.status === "OPEN") return "Abierta";
  return "Completada";
}

async function buildLedgerRows(
  input: Pick<ReportLedgerInput, "from" | "to" | "brandId" | "movementType">,
): Promise<LedgerRow[]> {
  const { from, to, brandId } = parseRange(input);
  const manualTypes = MANUAL_CASH_MOVEMENT_TYPES as readonly string[];

  const [movements, sales] = await Promise.all([
    prisma.cashMovement.findMany({
      where: {
        createdAt: { gte: from, lte: to },
        ...(input.movementType ? { type: input.movementType } : {}),
      },
      include: {
        shift: {
          select: {
            id: true,
            status: true,
            openedAt: true,
            closedAt: true,
            register: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 5000,
    }),
    prisma.sale.findMany({
      where: {
        createdAt: { gte: from, lte: to },
        status: { in: ["COMPLETED", "VOIDED", "OPEN"] },
      },
      select: {
        id: true,
        number: true,
        total: true,
        status: true,
        saleKind: true,
        fulfillmentStatus: true,
        paymentStatus: true,
        customerName: true,
        createdAt: true,
        cashShiftId: true,
        items: {
          select: {
            brandId: true,
            brandName: true,
          },
        },
        payments: {
          select: {
            status: true,
            paymentMethod: { select: { code: true, name: true } },
          },
        },
        cashShift: {
          select: {
            id: true,
            status: true,
            openedAt: true,
            closedAt: true,
            register: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 5000,
    }),
  ]);

  const movementRows: LedgerRow[] = movements.map((m) => {
    const type = m.type as CashMovementType;
    const isManual = manualTypes.includes(type);
    const isOut = toNumber(m.amount) < 0;
    const isVoid = type === "SALE_VOID_OUT";
    const amount = toNumber(m.amount);
    const isIncome =
      type === "OPENING" || type === "SALE_IN" || type === "CASH_IN" || amount > 0;
    const filterKeys: ReportLedgerCategory[] = [];
    if (isManual) filterKeys.push("movements");
    if (isVoid) filterKeys.push("voids");
    if (isIncome && !isVoid) filterKeys.push("income");
    if (isOut || type === "CASH_OUT" || type === "WITHDRAWAL") filterKeys.push("outflow");

    const methodCodes =
      type === "OPENING" ||
      type === "SALE_IN" ||
      type === "SALE_VOID_OUT" ||
      type === "CASH_IN" ||
      type === "CASH_OUT" ||
      type === "WITHDRAWAL"
        ? ["CASH"]
        : [];

    const badge = CASH_MOVEMENT_LABELS[type] ?? m.type;
    const registerName = m.shift.register.name;

    return {
      id: `mov-${m.id}`,
      at: m.createdAt.toISOString(),
      kind: "movement",
      category: isManual ? "Movimiento" : "Caja",
      badge,
      detail: m.reason || "—",
      amount,
      amountTone: isOut || isVoid ? "out" : "in",
      meta: `${registerName} · ${m.shift.status === "OPEN" ? "Turno abierto" : "Turno cerrado"}`,
      filterKeys,
      searchText: `${badge} ${m.reason} ${registerName}`.toLowerCase(),
      brandIds: [],
      methodCodes,
      shift: {
        id: m.shift.id,
        status: m.shift.status,
        openedAt: m.shift.openedAt.toISOString(),
        closedAt: m.shift.closedAt?.toISOString() ?? null,
        registerName,
      },
      movementType: type,
      saleNumber: null,
    };
  });

  const saleRows: LedgerRow[] = sales.flatMap((s) => {
    const brandIds = [...new Set(s.items.map((i) => i.brandId).filter(Boolean))];
    if (brandId && !brandIds.includes(brandId)) return [];

    const activePayments = s.payments.filter((p) => p.status !== "VOIDED");
    const methods = activePayments.map((p) => p.paymentMethod.name).join(", ");
    const methodCodes = [
      ...new Set(activePayments.map((p) => p.paymentMethod.code).filter(Boolean)),
    ];
    const brandNames = [
      ...new Set(s.items.map((i) => i.brandName).filter(Boolean)),
    ].join(" · ");
    const kindLabel =
      SALE_KIND_LABELS[(s.saleKind as SaleKind) ?? "COUNTER"] ?? s.saleKind ?? "Venta";
    const isVoid = s.status === "VOIDED";
    const filterKeys: ReportLedgerCategory[] = ["sales"];
    if (isVoid) filterKeys.push("voids");
    else filterKeys.push("income");

    const registerName = s.cashShift?.register.name ?? "Sin caja";
    const amount = isVoid ? -Math.abs(toNumber(s.total)) : toNumber(s.total);

    return [
      {
        id: `sale-${s.id}`,
        at: s.createdAt.toISOString(),
        kind: "sale" as const,
        category: kindLabel,
        badge: isVoid ? "Venta anulada" : kindLabel,
        detail: [s.number, s.customerName, brandNames].filter(Boolean).join(" · ") || s.number,
        amount,
        amountTone: (isVoid ? "out" : "in") as "in" | "out",
        meta: [
          saleStatusLabel(s),
          s.paymentStatus
            ? SALE_PAYMENT_STATUS_LABELS[s.paymentStatus as SalePaymentStatus] ??
              s.paymentStatus
            : null,
          methods || null,
          registerName,
        ]
          .filter(Boolean)
          .join(" · "),
        filterKeys,
        searchText:
          `${s.number} ${s.customerName ?? ""} ${brandNames} ${kindLabel} ${methods} ${methodCodes.join(" ")} ${registerName}`.toLowerCase(),
        brandIds,
        methodCodes,
        shift: s.cashShift
          ? {
              id: s.cashShift.id,
              status: s.cashShift.status,
              openedAt: s.cashShift.openedAt.toISOString(),
              closedAt: s.cashShift.closedAt?.toISOString() ?? null,
              registerName,
            }
          : null,
        movementType: null,
        saleNumber: s.number,
      },
    ];
  });

  // Si hay filtro de marca, ocultar movimientos sin marca (igual que en Caja).
  const filteredMovements = brandId
    ? movementRows.filter((row) => row.brandIds.includes(brandId))
    : movementRows;

  return [...filteredMovements, ...saleRows].sort(
    (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime(),
  );
}

export async function getReportsLedger(input: ReportLedgerInput) {
  const rows = await buildLedgerRows(input);
  const q = input.q?.trim().toLowerCase() ?? "";
  const category = input.category ?? "all";

  const filtered = rows.filter((row) => {
    if (category !== "all" && !row.filterKeys.includes(category)) return false;
    if (q && !row.searchText.includes(q)) return false;
    return true;
  });

  const page = input.page ?? 1;
  const limit = input.limit ?? 25;
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  const data = filtered.slice(start, start + limit);

  const totals = filtered.reduce(
    (acc, row) => {
      if (row.amountTone === "in") acc.inflow = roundMoney(acc.inflow + Math.abs(row.amount));
      if (row.amountTone === "out") acc.outflow = roundMoney(acc.outflow + Math.abs(row.amount));
      return acc;
    },
    { inflow: 0, outflow: 0 },
  );

  return {
    data,
    meta: {
      page: safePage,
      limit,
      total,
      totalPages,
      inflow: totals.inflow,
      outflow: totals.outflow,
      net: roundMoney(totals.inflow - totals.outflow),
    },
  };
}

export async function buildReportCsv(
  kind: ReportExportKind,
  input: ReportRangeInput,
  includeSensitive: boolean,
) {
  if (kind === "ledger") {
    const all = await buildLedgerRows(input);
    const rows: string[][] = [
      ["fecha", "tipo", "detalle", "info", "monto", "caja", "categoria"],
    ];
    for (const row of all) {
      rows.push([
        row.at,
        row.badge,
        row.detail,
        row.meta,
        String(row.amount),
        row.shift?.registerName ?? "",
        row.category,
      ]);
    }
    const body = rows.map((r) => r.map(csvEscape).join(";")).join("\n");
    return `\uFEFF${body}\n`;
  }

  const dashboard = await getReportsDashboard(input, includeSensitive);
  const rows: string[][] = [];

  if (kind === "sales") {
    rows.push(["fecha", "total", "cantidad_ventas"]);
    for (const d of dashboard.sales.daily) {
      rows.push([d.date, String(d.total), String(d.count)]);
    }
  } else if (kind === "inventory-low") {
    rows.push(["producto", "marca", "stock", "minimo"]);
    for (const p of dashboard.inventory.lowStock) {
      rows.push([p.name, p.brandName, String(p.quantity), String(p.minStock)]);
    }
  } else if (kind === "receivables") {
    rows.push(["codigo", "cliente", "telefono", "saldo"]);
    for (const c of dashboard.receivables.customers) {
      rows.push([c.code, c.name, c.phone ?? "", String(c.balance)]);
    }
  } else {
    rows.push(["codigo", "proveedor", "telefono", "saldo"]);
    for (const s of dashboard.payables.suppliers) {
      rows.push([s.code, s.name, s.phone ?? "", String(s.balance)]);
    }
  }

  const body = rows.map((r) => r.map(csvEscape).join(";")).join("\n");
  return `\uFEFF${body}\n`;
}
