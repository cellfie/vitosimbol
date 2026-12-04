import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type {
  CashCountInput,
  CloseCashShiftInput,
  CreateCashMovementInput,
  OpenCashShiftInput,
} from "@cabana/shared";
import { roundMoney } from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";

const REGISTER_CODE = "MAIN";

export async function ensureRegister() {
  const existing = await prisma.cashRegister.findUnique({ where: { code: REGISTER_CODE } });
  if (existing) return existing;
  return prisma.cashRegister.create({
    data: {
      id: randomUUID(),
      code: REGISTER_CODE,
      name: "Caja principal",
      isActive: true,
    },
  });
}

const shiftDetailInclude = {
  register: { select: { id: true, code: true, name: true } },
  movements: { orderBy: { createdAt: "desc" as const } },
  counts: { orderBy: { createdAt: "desc" as const } },
  sales: {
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
      items: {
        select: {
          brandId: true,
          brandName: true,
          lineTotal: true,
          productName: true,
        },
      },
      payments: {
        include: {
          paymentMethod: { select: { code: true, name: true, isCash: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" as const },
  },
} as const;

export async function getOpenShift() {
  return prisma.cashShift.findFirst({
    where: { status: "OPEN" },
    include: {
      register: { select: { id: true, code: true, name: true } },
    },
    orderBy: { openedAt: "desc" },
  });
}

export async function getShiftById(id: string) {
  const shift = await prisma.cashShift.findUnique({
    where: { id },
    include: shiftDetailInclude,
  });
  if (!shift) throw new AppError(404, "SHIFT_NOT_FOUND", "Turno de caja no encontrado");
  return shift;
}

export function computeExpectedCash(
  movements: Array<{ type: string; amount: Prisma.Decimal | number }>,
) {
  return roundMoney(
    movements.reduce((sum, m) => sum + toNumber(m.amount as { toString(): string }), 0),
  );
}

type MethodAgg = {
  code: string;
  name: string;
  isCash: boolean;
  amount: number;
  paymentsCount: number;
};

type BrandAgg = {
  brandId: string;
  brandName: string;
  amount: number;
  paidAllocated: number;
  itemsCount: number;
};

type BrandMethodAgg = {
  brandId: string;
  brandName: string;
  methodCode: string;
  methodName: string;
  isCash: boolean;
  amount: number;
};

function buildShiftBreakdowns(
  sales: Awaited<ReturnType<typeof getShiftById>>["sales"],
) {
  const byMethod = new Map<string, MethodAgg>();
  const byBrand = new Map<string, BrandAgg>();
  const byBrandMethod = new Map<string, BrandMethodAgg>();
  let cashSales = 0;
  let digitalSales = 0;
  let pendingPayments = 0;
  let voidedSales = 0;
  let paidTotal = 0;

  for (const sale of sales) {
    if (sale.status === "VOIDED") {
      voidedSales += 1;
      continue;
    }

    const brandTotals = new Map<string, { brandId: string; brandName: string; amount: number }>();
    for (const item of sale.items) {
      const lineTotal = toNumber(item.lineTotal);
      const prev = brandTotals.get(item.brandId);
      if (prev) prev.amount = roundMoney(prev.amount + lineTotal);
      else {
        brandTotals.set(item.brandId, {
          brandId: item.brandId,
          brandName: item.brandName,
          amount: lineTotal,
        });
      }
      const brand = byBrand.get(item.brandId) ?? {
        brandId: item.brandId,
        brandName: item.brandName,
        amount: 0,
        paidAllocated: 0,
        itemsCount: 0,
      };
      brand.amount = roundMoney(brand.amount + lineTotal);
      brand.itemsCount += 1;
      brand.brandName = item.brandName;
      byBrand.set(item.brandId, brand);
    }

    const itemsSubtotal = roundMoney(
      [...brandTotals.values()].reduce((s, b) => s + b.amount, 0),
    );

    for (const payment of sale.payments) {
      if (payment.status === "VOIDED") continue;
      const amount = toNumber(payment.amount);
      if (payment.status === "PENDING") {
        pendingPayments = roundMoney(pendingPayments + amount);
        continue;
      }
      // Solo CONFIRMED cuentan para el cuadre de cierre.
      const method = payment.paymentMethod;
      paidTotal = roundMoney(paidTotal + amount);
      if (method.isCash) cashSales = roundMoney(cashSales + amount);
      else digitalSales = roundMoney(digitalSales + amount);

      const methodRow = byMethod.get(method.code) ?? {
        code: method.code,
        name: method.name,
        isCash: method.isCash,
        amount: 0,
        paymentsCount: 0,
      };
      methodRow.amount = roundMoney(methodRow.amount + amount);
      methodRow.paymentsCount += 1;
      methodRow.name = method.name;
      byMethod.set(method.code, methodRow);

      if (brandTotals.size === 0 || itemsSubtotal <= 0.009) {
        continue;
      }
      let allocated = 0;
      const brands = [...brandTotals.values()];
      brands.forEach((brand, index) => {
        const share =
          index === brands.length - 1
            ? roundMoney(amount - allocated)
            : roundMoney((amount * brand.amount) / itemsSubtotal);
        allocated = roundMoney(allocated + share);
        const brandAgg = byBrand.get(brand.brandId);
        if (brandAgg) {
          brandAgg.paidAllocated = roundMoney(brandAgg.paidAllocated + share);
        }
        const key = `${brand.brandId}::${method.code}`;
        const bm = byBrandMethod.get(key) ?? {
          brandId: brand.brandId,
          brandName: brand.brandName,
          methodCode: method.code,
          methodName: method.name,
          isCash: method.isCash,
          amount: 0,
        };
        bm.amount = roundMoney(bm.amount + share);
        bm.brandName = brand.brandName;
        bm.methodName = method.name;
        byBrandMethod.set(key, bm);
      });
    }
  }

  const paymentsByMethod = [...byMethod.values()].sort((a, b) => {
    if (a.isCash !== b.isCash) return a.isCash ? -1 : 1;
    return b.amount - a.amount;
  });
  const salesByBrand = [...byBrand.values()].sort((a, b) => b.amount - a.amount);
  const paymentsByBrandMethod = [...byBrandMethod.values()].sort((a, b) => {
    if (a.brandName !== b.brandName) return a.brandName.localeCompare(b.brandName, "es");
    return b.amount - a.amount;
  });

  return {
    cashSales,
    digitalSales,
    pendingPayments,
    voidedSales,
    paidTotal,
    paymentsByMethod,
    salesByBrand,
    paymentsByBrandMethod,
  };
}

export function summarizeShift(
  shift: Awaited<ReturnType<typeof getShiftById>>,
) {
  const movements = shift.movements.map((m) => ({
    id: m.id,
    type: m.type,
    amount: toNumber(m.amount),
    reason: m.reason,
    referenceType: m.referenceType,
    referenceId: m.referenceId,
    createdById: m.createdById,
    createdAt: m.createdAt,
  }));

  const expectedCash = computeExpectedCash(shift.movements);
  const breakdown = buildShiftBreakdowns(shift.sales);

  const openOrders = shift.sales.filter(
    (s) => s.status === "OPEN" && s.saleKind === "ORDER",
  );
  const openSales = shift.sales.filter((s) => s.status === "OPEN");

  return {
    id: shift.id,
    status: shift.status,
    openingFloat: toNumber(shift.openingFloat),
    expectedCash: shift.expectedCash != null ? toNumber(shift.expectedCash) : expectedCash,
    countedCash: shift.countedCash != null ? toNumber(shift.countedCash) : null,
    difference: shift.difference != null ? toNumber(shift.difference) : null,
    expectedDigital:
      shift.expectedDigital != null
        ? toNumber(shift.expectedDigital)
        : breakdown.digitalSales,
    countedDigital: shift.countedDigital != null ? toNumber(shift.countedDigital) : null,
    digitalDifference:
      shift.digitalDifference != null ? toNumber(shift.digitalDifference) : null,
    openedAt: shift.openedAt,
    closedAt: shift.closedAt,
    openedById: shift.openedById,
    closedById: shift.closedById,
    notes: shift.notes,
    closingNotes: shift.closingNotes,
    register: shift.register,
    summary: {
      expectedCash,
      expectedDigital: breakdown.digitalSales,
      cashSales: breakdown.cashSales,
      digitalSales: breakdown.digitalSales,
      pendingPayments: breakdown.pendingPayments,
      paidTotal: breakdown.paidTotal,
      voidedSales: breakdown.voidedSales,
      salesCount: shift.sales.filter((s) => s.status !== "VOIDED").length,
      completedSalesCount: shift.sales.filter((s) => s.status === "COMPLETED").length,
      movementCount: shift.movements.length,
      openOrdersCount: openOrders.length,
      openSalesCount: openSales.length,
    },
    paymentsByMethod: breakdown.paymentsByMethod,
    salesByBrand: breakdown.salesByBrand,
    paymentsByBrandMethod: breakdown.paymentsByBrandMethod,
    openOrders: openOrders.map((s) => ({
      id: s.id,
      number: s.number,
      customerName: s.customerName,
      fulfillmentStatus: s.fulfillmentStatus,
      paymentStatus: s.paymentStatus,
      total: toNumber(s.total),
      createdAt: s.createdAt,
    })),
    movements,
    counts: shift.counts.map((c) => ({
      id: c.id,
      kind: c.kind,
      expectedCash: toNumber(c.expectedCash),
      countedCash: toNumber(c.countedCash),
      difference: toNumber(c.difference),
      notes: c.notes,
      createdById: c.createdById,
      createdAt: c.createdAt,
    })),
    sales: shift.sales.map((s) => ({
      id: s.id,
      number: s.number,
      total: toNumber(s.total),
      status: s.status,
      saleKind: s.saleKind,
      fulfillmentStatus: s.fulfillmentStatus,
      paymentStatus: s.paymentStatus,
      customerName: s.customerName,
      createdAt: s.createdAt,
      brands: [...new Map(
        s.items.map((i) => [i.brandId, { brandId: i.brandId, brandName: i.brandName }]),
      ).values()],
      payments: s.payments.map((p) => ({
        amount: toNumber(p.amount),
        status: p.status,
        method: p.paymentMethod,
      })),
    })),
  };
}

export async function openCashShift(input: OpenCashShiftInput, actorId: string, ip?: string | null) {
  const register = await ensureRegister();

  const shift = await prisma.$transaction(async (tx) => {
    // Bloqueo de fila del registro para evitar dos turnos OPEN en carrera.
    await tx.$queryRaw`SELECT id FROM cash_registers WHERE id = ${register.id} FOR UPDATE`;

    const open = await tx.cashShift.findFirst({
      where: { status: "OPEN" },
      orderBy: { openedAt: "desc" },
    });
    if (open) {
      throw new AppError(409, "SHIFT_ALREADY_OPEN", "Ya hay un turno de caja abierto");
    }

    const created = await tx.cashShift.create({
      data: {
        id: randomUUID(),
        registerId: register.id,
        openedById: actorId,
        status: "OPEN",
        openingFloat: new Prisma.Decimal(roundMoney(input.openingFloat)),
        notes: input.notes ?? null,
      },
      include: {
        register: { select: { id: true, code: true, name: true } },
      },
    });

    if (input.openingFloat > 0) {
      await tx.cashMovement.create({
        data: {
          id: randomUUID(),
          shiftId: created.id,
          type: "OPENING",
          amount: new Prisma.Decimal(roundMoney(input.openingFloat)),
          reason: "Fondo inicial de caja",
          createdById: actorId,
        },
      });
    }

    return created;
  });

  await writeAuditLog({
    actorId,
    action: "cash.shift.open",
    entityType: "cash_shift",
    entityId: shift.id,
    summary: `Apertura de caja con fondo ${input.openingFloat}`,
    ipAddress: ip,
  });

  return shift;
}

export async function createCashMovement(
  input: CreateCashMovementInput,
  actorId: string,
  ip?: string | null,
) {
  const shift = await getOpenShift();
  if (!shift) {
    throw new AppError(409, "NO_OPEN_SHIFT", "No hay turno de caja abierto");
  }

  const signedAmount =
    input.type === "CASH_IN" ? roundMoney(input.amount) : roundMoney(-input.amount);

  const movement = await prisma.cashMovement.create({
    data: {
      id: randomUUID(),
      shiftId: shift.id,
      type: input.type,
      amount: new Prisma.Decimal(signedAmount),
      reason: input.reason,
      createdById: actorId,
    },
  });

  await writeAuditLog({
    actorId,
    action: "cash.movement.create",
    entityType: "cash_movement",
    entityId: movement.id,
    summary: `${input.type} ${signedAmount}: ${input.reason}`,
    metadata: { shiftId: shift.id, type: input.type, amount: signedAmount },
    ipAddress: ip,
  });

  return movement;
}

export async function createCashCount(
  input: CashCountInput,
  actorId: string,
  ip?: string | null,
) {
  const open = await getOpenShift();
  if (!open) {
    throw new AppError(409, "NO_OPEN_SHIFT", "No hay turno de caja abierto");
  }
  const shift = await getShiftById(open.id);
  const expectedCash = computeExpectedCash(shift.movements);
  const countedCash = roundMoney(input.countedCash);
  const difference = roundMoney(countedCash - expectedCash);

  const count = await prisma.cashCount.create({
    data: {
      id: randomUUID(),
      shiftId: shift.id,
      kind: "INTERIM",
      expectedCash: new Prisma.Decimal(expectedCash),
      countedCash: new Prisma.Decimal(countedCash),
      difference: new Prisma.Decimal(difference),
      notes: input.notes ?? null,
      createdById: actorId,
    },
  });

  await writeAuditLog({
    actorId,
    action: "cash.count.create",
    entityType: "cash_count",
    entityId: count.id,
    summary: `Arqueo intermedio: contado ${countedCash}, teórico ${expectedCash}, diff ${difference}`,
    ipAddress: ip,
  });

  return count;
}

export async function closeCashShift(
  input: CloseCashShiftInput,
  actorId: string,
  ip?: string | null,
) {
  const open = await getOpenShift();
  if (!open) {
    throw new AppError(409, "NO_OPEN_SHIFT", "No hay turno de caja abierto");
  }

  const { listOpenSalesForShift } = await import("../pos/pos.service.js");
  const openSales = await listOpenSalesForShift(open.id);
  if (openSales.length > 0) {
    const orderCount = openSales.filter((s) => s.saleKind === "ORDER").length;
    const label =
      orderCount === openSales.length
        ? openSales.length === 1
          ? "1 pedido abierto"
          : `${openSales.length} pedidos abiertos`
        : openSales.length === 1
          ? "1 venta/pedido abierto"
          : `${openSales.length} ventas/pedidos abiertos`;
    throw new AppError(
      409,
      "OPEN_ORDERS_PENDING",
      `No se puede cerrar caja: hay ${label} en este turno. Terminálos o cancelalos antes.`,
      {
        count: openSales.length,
        orderCount,
        orders: openSales.map((s) => ({
          id: s.id,
          number: s.number,
          saleKind: s.saleKind,
          customerName: s.customerName,
          fulfillmentStatus: s.fulfillmentStatus,
          paymentStatus: s.paymentStatus,
          total: toNumber(s.total),
        })),
      },
    );
  }

  const shift = await getShiftById(open.id);
  const expectedCash = computeExpectedCash(shift.movements);
  const breakdown = buildShiftBreakdowns(shift.sales);
  const expectedDigital = breakdown.digitalSales;
  const countedCash = roundMoney(input.countedCash);
  const countedDigital = roundMoney(input.countedDigital);
  const difference = roundMoney(countedCash - expectedCash);
  const digitalDifference = roundMoney(countedDigital - expectedDigital);

  const { getOperationalLimits } = await import("../settings/settings.service.js");
  const limits = await getOperationalLimits();
  if (limits.requireCashCountOnClose && input.countedCash == null) {
    throw new AppError(400, "CASH_COUNT_REQUIRED", "El cierre requiere el conteo de efectivo");
  }
  const maxDiff = toNumber(limits.maxCashDifferenceWithoutNote);
  const needsNote =
    Math.abs(difference) > maxDiff + 0.009 ||
    Math.abs(digitalDifference) > maxDiff + 0.009;
  if (needsNote && !(input.notes && input.notes.trim().length >= 3)) {
    throw new AppError(
      400,
      "CASH_DIFF_NOTE_REQUIRED",
      `Hay diferencias de arqueo (efectivo ${difference}, virtual ${digitalDifference}) que superan el límite sin nota (${maxDiff}). Agregá una nota.`,
    );
  }

  const closed = await prisma.$transaction(async (tx) => {
    await tx.cashCount.create({
      data: {
        id: randomUUID(),
        shiftId: shift.id,
        kind: "CLOSING",
        expectedCash: new Prisma.Decimal(expectedCash),
        countedCash: new Prisma.Decimal(countedCash),
        difference: new Prisma.Decimal(difference),
        notes: input.notes ?? null,
        createdById: actorId,
      },
    });

    return tx.cashShift.update({
      where: { id: shift.id },
      data: {
        status: "CLOSED",
        closedAt: new Date(),
        closedById: actorId,
        expectedCash: new Prisma.Decimal(expectedCash),
        countedCash: new Prisma.Decimal(countedCash),
        difference: new Prisma.Decimal(difference),
        expectedDigital: new Prisma.Decimal(expectedDigital),
        countedDigital: new Prisma.Decimal(countedDigital),
        digitalDifference: new Prisma.Decimal(digitalDifference),
        closingNotes: input.notes ?? null,
      },
      include: {
        register: { select: { id: true, code: true, name: true } },
      },
    });
  });

  await writeAuditLog({
    actorId,
    action: "cash.shift.close",
    entityType: "cash_shift",
    entityId: closed.id,
    summary: `Cierre de caja: efectivo ${countedCash}/${expectedCash} (${difference}), virtual ${countedDigital}/${expectedDigital} (${digitalDifference})`,
    metadata: {
      expectedCash,
      countedCash,
      difference,
      expectedDigital,
      countedDigital,
      digitalDifference,
    },
    ipAddress: ip,
  });

  return closed;
}

export async function listShifts(filters: {
  page?: number;
  limit?: number;
  status?: string;
}) {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(Math.max(1, filters.limit ?? 30), 100);
  const skip = (page - 1) * limit;
  const where = { status: filters.status };

  const [total, rows] = await Promise.all([
    prisma.cashShift.count({ where }),
    prisma.cashShift.findMany({
      where,
      include: {
        register: { select: { id: true, code: true, name: true } },
        movements: true,
        sales: { select: { id: true, status: true, total: true } },
      },
      orderBy: { openedAt: "desc" },
      skip,
      take: limit,
    }),
  ]);

  return {
    data: rows,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export function serializeShiftList(
  rows: Awaited<ReturnType<typeof listShifts>>["data"],
) {
  return rows.map((shift) => {
    const expected =
      shift.expectedCash != null
        ? toNumber(shift.expectedCash)
        : computeExpectedCash(shift.movements);
    return {
      id: shift.id,
      status: shift.status,
      openingFloat: toNumber(shift.openingFloat),
      expectedCash: expected,
      countedCash: shift.countedCash != null ? toNumber(shift.countedCash) : null,
      difference: shift.difference != null ? toNumber(shift.difference) : null,
      expectedDigital:
        shift.expectedDigital != null ? toNumber(shift.expectedDigital) : null,
      countedDigital:
        shift.countedDigital != null ? toNumber(shift.countedDigital) : null,
      digitalDifference:
        shift.digitalDifference != null ? toNumber(shift.digitalDifference) : null,
      openedAt: shift.openedAt,
      closedAt: shift.closedAt,
      openedById: shift.openedById,
      closedById: shift.closedById,
      notes: shift.notes,
      closingNotes: shift.closingNotes,
      register: shift.register,
      salesCount: shift.sales.filter((s) => s.status === "COMPLETED").length,
      movementCount: shift.movements.length,
    };
  });
}
