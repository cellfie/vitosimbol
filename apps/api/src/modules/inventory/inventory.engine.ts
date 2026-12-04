import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { InventoryMovementType } from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";

export type ApplyMovementInput = {
  productId: string;
  type: InventoryMovementType;
  /** Cambio en quantity (kg abiertos / stock normal). */
  quantityChange: number;
  /** Cambio en unidades intactas (solo dualMode). */
  intactUnitsChange?: number;
  unitCost?: number;
  reason: string;
  referenceType?: string | null;
  referenceId?: string | null;
  expiresAt?: Date | null;
  allowNegative?: boolean;
  createdById?: string | null;
};

function round4(n: number) {
  return Number(n.toFixed(4));
}

async function ensureBalance(
  tx: Prisma.TransactionClient,
  productId: string,
  fallbackCost: number,
) {
  const existing = await tx.inventoryBalance.findUnique({ where: { productId } });
  if (existing) return existing;
  return tx.inventoryBalance.create({
    data: {
      id: randomUUID(),
      productId,
      quantity: new Prisma.Decimal(0),
      intactUnits: new Prisma.Decimal(0),
      avgUnitCost: new Prisma.Decimal(fallbackCost),
    },
  });
}

async function consumeLotsFifo(
  tx: Prisma.TransactionClient,
  productId: string,
  quantityOut: number,
) {
  let remaining = quantityOut;
  const lots = await tx.inventoryLot.findMany({
    where: { productId, remaining: { gt: 0 } },
    orderBy: [{ expiresAt: "asc" }, { createdAt: "asc" }],
  });

  for (const lot of lots) {
    if (remaining <= 0) break;
    const available = toNumber(lot.remaining);
    const take = Math.min(available, remaining);
    await tx.inventoryLot.update({
      where: { id: lot.id },
      data: { remaining: new Prisma.Decimal(round4(available - take)) },
    });
    remaining = round4(remaining - take);
  }
}

function totalKg(opts: {
  dualMode: boolean;
  intactUnits: number;
  opened: number;
  unitWeight: number;
}) {
  if (!opts.dualMode) return opts.opened;
  return round4(opts.intactUnits * opts.unitWeight + opts.opened);
}

/**
 * Aplica un movimiento dentro de una transacción existente (ventas/compras/sándwiches).
 */
export async function applyInventoryMovementInTx(
  tx: Prisma.TransactionClient,
  input: ApplyMovementInput,
) {
  const intactChange = input.intactUnitsChange ?? 0;
  if (input.quantityChange === 0 && intactChange === 0) {
    throw new AppError(400, "QTY_ZERO", "La cantidad del movimiento no puede ser 0");
  }

  const product = await tx.product.findUnique({ where: { id: input.productId } });
  if (!product || !product.isActive) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado o inactivo");
  }

  const dualMode = product.dualMode;
  const unitWeight = product.unitWeight != null ? toNumber(product.unitWeight) : 0;

  if (!dualMode && intactChange !== 0) {
    throw new AppError(
      400,
      "NOT_DUAL_MODE",
      "Este producto no maneja unidades intactas",
    );
  }
  if (dualMode && intactChange !== 0 && unitWeight <= 0) {
    throw new AppError(
      400,
      "UNIT_WEIGHT_REQUIRED",
      "El producto dual requiere peso por unidad configurado",
    );
  }

  await ensureBalance(tx, input.productId, toNumber(product.costPrice));
  await tx.$executeRaw`
    SELECT id FROM inventory_balances WHERE product_id = ${input.productId} FOR UPDATE
  `;
  const balance = await tx.inventoryBalance.findUniqueOrThrow({
    where: { productId: input.productId },
  });

  const openedBefore = toNumber(balance.quantity);
  const intactBefore = toNumber(balance.intactUnits);
  const avgBefore = toNumber(balance.avgUnitCost);
  const openedAfter = round4(openedBefore + input.quantityChange);
  const intactAfter = round4(intactBefore + intactChange);

  if ((openedAfter < 0 || intactAfter < 0) && !input.allowNegative) {
    const parts: string[] = [];
    if (dualMode) {
      parts.push(`intactas ${intactBefore}`, `abierto ${openedBefore}`);
    } else {
      parts.push(`disponible ${openedBefore}`);
    }
    throw new AppError(
      409,
      "INSUFFICIENT_STOCK",
      `Stock insuficiente. ${parts.join(", ")}`,
    );
  }

  const kgBefore = totalKg({
    dualMode,
    intactUnits: intactBefore,
    opened: openedBefore,
    unitWeight,
  });
  const kgAfter = totalKg({
    dualMode,
    intactUnits: intactAfter,
    opened: openedAfter,
    unitWeight,
  });
  const kgChange = round4(kgAfter - kgBefore);

  let unitCost = input.unitCost;
  let avgAfter = avgBefore;

  if (kgChange > 0) {
    unitCost = unitCost ?? toNumber(product.costPrice);
    if (kgBefore <= 0) {
      avgAfter = unitCost;
    } else {
      avgAfter = round4((kgBefore * avgBefore + kgChange * unitCost) / kgAfter);
    }
  } else {
    unitCost = avgBefore;
  }

  const movement = await tx.inventoryMovement.create({
    data: {
      id: randomUUID(),
      productId: input.productId,
      type: input.type,
      quantityChange: new Prisma.Decimal(kgChange),
      unitCost: new Prisma.Decimal(round4(unitCost ?? 0)),
      balanceAfter: new Prisma.Decimal(kgAfter),
      avgCostAfter: new Prisma.Decimal(round4(avgAfter)),
      reason: input.reason,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      expiresAt: input.expiresAt ?? null,
      allowNegative: Boolean(input.allowNegative),
      createdById: input.createdById ?? null,
    },
  });

  await tx.inventoryBalance.update({
    where: { productId: input.productId },
    data: {
      quantity: new Prisma.Decimal(openedAfter),
      intactUnits: new Prisma.Decimal(intactAfter),
      avgUnitCost: new Prisma.Decimal(round4(avgAfter)),
    },
  });

  // Lotes solo sobre kg abiertos (entradas a quantity).
  if (input.quantityChange > 0 && (product.trackExpiry || input.expiresAt)) {
    await tx.inventoryLot.create({
      data: {
        id: randomUUID(),
        productId: input.productId,
        movementId: movement.id,
        quantity: new Prisma.Decimal(input.quantityChange),
        remaining: new Prisma.Decimal(input.quantityChange),
        expiresAt: input.expiresAt ?? null,
      },
    });
  }

  if (input.quantityChange < 0 && product.trackExpiry) {
    await consumeLotsFifo(tx, input.productId, Math.abs(input.quantityChange));
  }

  return {
    movement,
    balance: {
      productId: input.productId,
      quantity: openedAfter,
      intactUnits: intactAfter,
      avgUnitCost: round4(avgAfter),
      totalKg: kgAfter,
    },
    lowStock: kgAfter < toNumber(product.minStock),
    negativeStock: kgAfter < 0 || intactAfter < 0,
  };
}

/**
 * Abre N unidades intactas → suma N * unitWeight a kg abiertos.
 */
export async function openIntactUnitsInTx(
  tx: Prisma.TransactionClient,
  input: {
    productId: string;
    units: number;
    createdById?: string | null;
    reason?: string;
  },
) {
  const units = Math.floor(input.units);
  if (units <= 0) {
    throw new AppError(400, "QTY_ZERO", "Indicá al menos 1 unidad para abrir");
  }

  const product = await tx.product.findUnique({ where: { id: input.productId } });
  if (!product || !product.isActive) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado o inactivo");
  }
  if (!product.dualMode || product.unitWeight == null) {
    throw new AppError(
      400,
      "NOT_DUAL_MODE",
      "Solo productos en modo dual pueden abrir unidades",
    );
  }

  const unitWeight = toNumber(product.unitWeight);
  return applyInventoryMovementInTx(tx, {
    productId: input.productId,
    type: "UNIT_OPEN",
    quantityChange: round4(units * unitWeight),
    intactUnitsChange: -units,
    reason: input.reason ?? `Apertura de ${units} unidad${units === 1 ? "" : "es"}`,
    createdById: input.createdById ?? null,
  });
}

/**
 * Cierra N unidades → resta N * unitWeight de kg abiertos y suma N intactas.
 * Sirve para revertir una apertura accidental si todavía hay kg abiertos suficientes.
 */
export async function closeIntactUnitsInTx(
  tx: Prisma.TransactionClient,
  input: {
    productId: string;
    units: number;
    createdById?: string | null;
    reason?: string;
  },
) {
  const units = Math.floor(input.units);
  if (units <= 0) {
    throw new AppError(400, "QTY_ZERO", "Indicá al menos 1 unidad para cerrar");
  }

  const product = await tx.product.findUnique({ where: { id: input.productId } });
  if (!product || !product.isActive) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado o inactivo");
  }
  if (!product.dualMode || product.unitWeight == null) {
    throw new AppError(
      400,
      "NOT_DUAL_MODE",
      "Solo productos en modo dual pueden cerrar unidades",
    );
  }

  const unitWeight = toNumber(product.unitWeight);
  const kgToClose = round4(units * unitWeight);

  return applyInventoryMovementInTx(tx, {
    productId: input.productId,
    type: "UNIT_CLOSE",
    quantityChange: -kgToClose,
    intactUnitsChange: units,
    reason:
      input.reason ??
      `Cierre / reversión de ${units} unidad${units === 1 ? "" : "es"}`,
    createdById: input.createdById ?? null,
  });
}

/**
 * Aplica un movimiento de inventario con WAC y bloqueo de fila.
 */
export async function applyInventoryMovement(input: ApplyMovementInput) {
  return prisma.$transaction(async (tx) => applyInventoryMovementInTx(tx, input));
}

export async function openIntactUnits(input: {
  productId: string;
  units: number;
  createdById?: string | null;
}) {
  return prisma.$transaction(async (tx) => openIntactUnitsInTx(tx, input));
}

export async function closeIntactUnits(input: {
  productId: string;
  units: number;
  createdById?: string | null;
}) {
  return prisma.$transaction(async (tx) => closeIntactUnitsInTx(tx, input));
}
