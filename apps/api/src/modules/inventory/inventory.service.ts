import type {
  CloseIntactUnitInput,
  OpenIntactUnitInput,
  StockAdjustmentInput,
  StockEntryInput,
  StockWasteInput,
} from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";
import {
  applyInventoryMovement,
  closeIntactUnits,
  openIntactUnits,
} from "./inventory.engine.js";

function round4(n: number) {
  return Number(n.toFixed(4));
}

export async function listBalances(filters: {
  brandId?: string;
  q?: string;
  lowStockOnly?: boolean;
  includeZero?: boolean;
  includeInactive?: boolean;
}) {
  const balances = await prisma.inventoryBalance.findMany({
    where: {
      product: {
        isActive: filters.includeInactive ? undefined : true,
        brandId: filters.brandId,
        OR: filters.q
          ? [
              { name: { contains: filters.q } },
              { sku: { contains: filters.q } },
              { barcode: { contains: filters.q } },
            ]
          : undefined,
      },
    },
    include: {
      product: {
        include: {
          brand: { select: { id: true, code: true, name: true } },
          baseUnit: { select: { id: true, code: true, symbol: true, name: true } },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return balances
    .map((b) => {
      const opened = toNumber(b.quantity);
      const intactUnits = toNumber(b.intactUnits);
      const dualMode = b.product.dualMode;
      const unitWeight = b.product.unitWeight != null ? toNumber(b.product.unitWeight) : null;
      const totalKg =
        dualMode && unitWeight != null
          ? round4(intactUnits * unitWeight + opened)
          : opened;
      const minStock = toNumber(b.product.minStock);
      return {
        productId: b.productId,
        quantity: opened,
        intactUnits,
        totalKg,
        dualMode,
        unitWeight,
        avgUnitCost: toNumber(b.avgUnitCost),
        inventoryValue: Number((totalKg * toNumber(b.avgUnitCost)).toFixed(2)),
        minStock,
        lowStock: totalKg < minStock,
        negativeStock: totalKg < 0 || intactUnits < 0,
        trackExpiry: b.product.trackExpiry,
        product: {
          id: b.product.id,
          name: b.product.name,
          sku: b.product.sku,
          barcode: b.product.barcode,
          brand: b.product.brand,
          baseUnit: b.product.baseUnit,
          dualMode,
          unitWeight,
        },
        updatedAt: b.updatedAt,
      };
    })
    .filter((row) => {
      if (filters.lowStockOnly && !row.lowStock && !row.negativeStock) return false;
      if (
        !filters.includeZero &&
        row.totalKg === 0 &&
        row.intactUnits === 0 &&
        !row.lowStock
      ) {
        return false;
      }
      return true;
    });
}

export async function listMovements(filters: {
  productId?: string;
  type?: string;
  limit?: number;
  page?: number;
}) {
  const take = Math.min(Math.max(filters.limit ?? 100, 1), 300);
  const page = Math.max(filters.page ?? 1, 1);
  const skip = (page - 1) * take;
  const where = {
    productId: filters.productId,
    type: filters.type,
  };

  const [total, movements] = await Promise.all([
    prisma.inventoryMovement.count({ where }),
    prisma.inventoryMovement.findMany({
      where,
      include: {
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            dualMode: true,
            brand: { select: { code: true, name: true } },
            baseUnit: {
              select: { id: true, code: true, symbol: true, name: true, allowsDecimal: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take,
      skip,
    }),
  ]);

  return {
    data: movements.map((m) => ({
      id: m.id,
      productId: m.productId,
      product: m.product,
      type: m.type,
      quantityChange: toNumber(m.quantityChange),
      unitCost: toNumber(m.unitCost),
      balanceAfter: toNumber(m.balanceAfter),
      avgCostAfter: toNumber(m.avgCostAfter),
      reason: m.reason,
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      expiresAt: m.expiresAt,
      allowNegative: m.allowNegative,
      createdById: m.createdById,
      createdAt: m.createdAt,
    })),
    meta: {
      page,
      limit: take,
      total,
      totalPages: Math.max(1, Math.ceil(total / take)),
    },
  };
}

export async function listLots(filters: {
  productId?: string;
  expiringWithinDays?: number;
  onlyWithRemaining?: boolean;
}) {
  const expiringBefore =
    filters.expiringWithinDays != null
      ? new Date(Date.now() + filters.expiringWithinDays * 24 * 60 * 60 * 1000)
      : undefined;

  const lots = await prisma.inventoryLot.findMany({
    where: {
      productId: filters.productId,
      remaining: filters.onlyWithRemaining === false ? undefined : { gt: 0 },
      expiresAt: expiringBefore ? { lte: expiringBefore } : undefined,
    },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          brand: { select: { code: true, name: true } },
          baseUnit: { select: { symbol: true } },
        },
      },
    },
    orderBy: [{ expiresAt: "asc" }, { createdAt: "asc" }],
    take: 200,
  });

  return lots.map((lot) => ({
    id: lot.id,
    productId: lot.productId,
    product: lot.product,
    quantity: toNumber(lot.quantity),
    remaining: toNumber(lot.remaining),
    expiresAt: lot.expiresAt,
    movementId: lot.movementId,
    createdAt: lot.createdAt,
  }));
}

export async function createStockEntry(
  input: StockEntryInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const product = await prisma.product.findUnique({ where: { id: input.productId } });
  if (!product || !product.isActive) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado o inactivo");
  }

  const asIntact = Boolean(input.asIntactUnits);
  if (asIntact && !product.dualMode) {
    throw new AppError(
      400,
      "NOT_DUAL_MODE",
      "Solo productos en modo dual admiten entrada como unidades intactas",
    );
  }
  if (asIntact && !Number.isInteger(input.quantity)) {
    throw new AppError(
      400,
      "INTACT_UNITS_INTEGER",
      "Las unidades intactas deben ser un número entero",
    );
  }

  const result = await applyInventoryMovement({
    productId: input.productId,
    type: input.type ?? "OPENING",
    quantityChange: asIntact ? 0 : input.quantity,
    intactUnitsChange: asIntact ? input.quantity : 0,
    unitCost: input.unitCost,
    reason: input.reason,
    expiresAt: asIntact ? null : (input.expiresAt ?? null),
    createdById: actorId,
  });

  await writeAuditLog({
    actorId,
    action: "inventory.entry",
    entityType: "product",
    entityId: input.productId,
    summary: asIntact
      ? `Entrada de unidades intactas: +${input.quantity}`
      : `Entrada de stock (kg): +${input.quantity}`,
    metadata: {
      type: input.type ?? "OPENING",
      movementId: result.movement.id,
      asIntactUnits: asIntact,
    },
    ipAddress,
  });

  return result;
}

export async function createStockAdjustment(
  input: StockAdjustmentInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const product = await prisma.product.findUnique({ where: { id: input.productId } });
  if (!product || !product.isActive) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado o inactivo");
  }

  const asIntact = Boolean(input.asIntactUnits);
  if (asIntact && !product.dualMode) {
    throw new AppError(
      400,
      "NOT_DUAL_MODE",
      "Solo productos en modo dual admiten ajuste de unidades intactas",
    );
  }
  if (asIntact && !Number.isInteger(input.quantityChange)) {
    throw new AppError(
      400,
      "INTACT_UNITS_INTEGER",
      "Las unidades intactas deben ser un número entero",
    );
  }

  if (input.allowNegative !== true) {
    const balance = await prisma.inventoryBalance.findUnique({
      where: { productId: input.productId },
    });
    if (asIntact) {
      const current = balance ? toNumber(balance.intactUnits) : 0;
      if (current + input.quantityChange < 0) {
        throw new AppError(
          409,
          "INSUFFICIENT_STOCK",
          "El ajuste dejaría unidades intactas en negativo. Marcá allowNegative con permiso de autorización.",
        );
      }
    } else if (input.quantityChange < 0) {
      const current = balance ? toNumber(balance.quantity) : 0;
      if (current + input.quantityChange < 0) {
        throw new AppError(
          409,
          "INSUFFICIENT_STOCK",
          "El ajuste dejaría stock negativo. Marcá allowNegative con permiso de autorización.",
        );
      }
    }
  }

  const result = await applyInventoryMovement({
    productId: input.productId,
    type: "ADJUSTMENT",
    quantityChange: asIntact ? 0 : input.quantityChange,
    intactUnitsChange: asIntact ? input.quantityChange : 0,
    unitCost: input.unitCost,
    reason: input.reason,
    expiresAt: asIntact ? null : (input.expiresAt ?? null),
    allowNegative: Boolean(input.allowNegative),
    createdById: actorId,
  });

  const signed =
    input.quantityChange > 0 ? `+${input.quantityChange}` : String(input.quantityChange);
  await writeAuditLog({
    actorId,
    action: "inventory.adjustment",
    entityType: "product",
    entityId: input.productId,
    summary: asIntact
      ? `Ajuste de unidades intactas: ${signed}`
      : `Ajuste de stock (kg): ${signed}`,
    metadata: {
      movementId: result.movement.id,
      allowNegative: Boolean(input.allowNegative),
      asIntactUnits: asIntact,
    },
    ipAddress,
  });

  return result;
}

export async function createStockWaste(
  input: StockWasteInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const product = await prisma.product.findUnique({ where: { id: input.productId } });
  if (!product || !product.isActive) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado o inactivo");
  }

  const asIntact = Boolean(input.asIntactUnits);
  if (asIntact && !product.dualMode) {
    throw new AppError(
      400,
      "NOT_DUAL_MODE",
      "Solo productos en modo dual admiten merma de unidades intactas",
    );
  }
  if (asIntact && !Number.isInteger(input.quantity)) {
    throw new AppError(
      400,
      "INTACT_UNITS_INTEGER",
      "Las unidades intactas deben ser un número entero",
    );
  }

  const qty = Math.abs(input.quantity);
  const result = await applyInventoryMovement({
    productId: input.productId,
    type: input.type ?? "WASTE",
    quantityChange: asIntact ? 0 : -qty,
    intactUnitsChange: asIntact ? -qty : 0,
    reason: input.reason,
    expiresAt: asIntact ? null : (input.expiresAt ?? null),
    allowNegative: Boolean(input.allowNegative),
    createdById: actorId,
  });

  await writeAuditLog({
    actorId,
    action: input.type === "EXPIRY" ? "inventory.expiry" : "inventory.waste",
    entityType: "product",
    entityId: input.productId,
    summary: `${input.type === "EXPIRY" ? "Vencimiento" : "Merma"}${
      asIntact ? " (unidades)" : " (kg)"
    }: -${qty}`,
    metadata: { movementId: result.movement.id, asIntactUnits: asIntact },
    ipAddress,
  });

  return result;
}

export async function openProductUnit(
  input: OpenIntactUnitInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const units = input.units ?? 1;
  const result = await openIntactUnits({
    productId: input.productId,
    units,
    createdById: actorId,
  });

  await writeAuditLog({
    actorId,
    action: "inventory.open_unit",
    entityType: "product",
    entityId: input.productId,
    summary: `Apertura de ${units} unidad${units === 1 ? "" : "es"}`,
    metadata: { movementId: result.movement.id, units },
    ipAddress,
  });

  return result;
}

export async function closeProductUnit(
  input: CloseIntactUnitInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const units = input.units ?? 1;
  const result = await closeIntactUnits({
    productId: input.productId,
    units,
    createdById: actorId,
  });

  await writeAuditLog({
    actorId,
    action: "inventory.close_unit",
    entityType: "product",
    entityId: input.productId,
    summary: `Cierre / reversión de ${units} unidad${units === 1 ? "" : "es"}`,
    metadata: { movementId: result.movement.id, units },
    ipAddress,
  });

  return result;
}
