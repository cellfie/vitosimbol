import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type {
  CreatePurchaseInput,
  CreateSupplierInput,
  SupplierAdjustmentInput,
  SupplierPaymentInput,
  UpdateSupplierInput,
  VoidPurchaseInput,
} from "@cabana/shared";
import { roundMoney, roundQty } from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";
import { getOpenShift } from "../cash/cash.service.js";
import { applyInventoryMovementInTx } from "../inventory/inventory.engine.js";

function emptyToNull(value?: string | null) {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

async function nextSupplierCode(tx: Prisma.TransactionClient) {
  const last = await tx.supplier.findFirst({
    orderBy: { createdAt: "desc" },
    select: { code: true },
  });
  let next = 1;
  if (last?.code) {
    const match = /^P-(\d+)$/.exec(last.code);
    if (match) next = Number(match[1]) + 1;
  }
  return `P-${String(next).padStart(5, "0")}`;
}

async function nextPurchaseNumber(tx: Prisma.TransactionClient, year: number) {
  const existing = await tx.purchaseSequence.findUnique({ where: { year } });
  let next = 1;
  if (!existing) {
    await tx.purchaseSequence.create({ data: { year, lastNumber: 1 } });
  } else {
    next = existing.lastNumber + 1;
    await tx.purchaseSequence.update({
      where: { year },
      data: { lastNumber: next },
    });
  }
  return `COM-${year}-${String(next).padStart(6, "0")}`;
}

export function serializeSupplier(row: {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  document: string | null;
  notes: string | null;
  currentBalance: Prisma.Decimal;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    phone: row.phone,
    email: row.email,
    document: row.document,
    notes: row.notes,
    currentBalance: toNumber(row.currentBalance),
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listSuppliers(filters: {
  q?: string;
  /** active (default) | inactive | all */
  status?: "active" | "inactive" | "all";
  includeInactive?: boolean;
  withBalanceOnly?: boolean;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(Math.max(1, filters.limit ?? 100), 200);
  const skip = (page - 1) * limit;
  const status: "active" | "inactive" | "all" =
    filters.status === "inactive" || filters.status === "all"
      ? filters.status
      : filters.includeInactive
        ? "all"
        : "active";

  const where: Prisma.SupplierWhereInput = {
    isActive: status === "all" ? undefined : status === "active",
    currentBalance: filters.withBalanceOnly ? { gt: 0 } : undefined,
    OR: filters.q
      ? [
          { name: { contains: filters.q } },
          { code: { contains: filters.q } },
          { phone: { contains: filters.q } },
          { document: { contains: filters.q } },
        ]
      : undefined,
  };

  const [total, rows] = await Promise.all([
    prisma.supplier.count({ where }),
    prisma.supplier.findMany({
      where,
      orderBy: [{ name: "asc" }],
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

export async function getSupplier(id: string) {
  const supplier = await prisma.supplier.findUnique({ where: { id } });
  if (!supplier) throw new AppError(404, "SUPPLIER_NOT_FOUND", "Proveedor no encontrado");
  return supplier;
}

export async function getSupplierDetail(id: string) {
  const supplier = await getSupplier(id);
  const ledger = await prisma.supplierLedger.findMany({
    where: { supplierId: id },
    orderBy: { createdAt: "desc" },
    take: 80,
  });
  const purchases = await prisma.purchase.findMany({
    where: { supplierId: id },
    orderBy: { createdAt: "desc" },
    take: 40,
    include: { items: true },
  });
  return { supplier, ledger, purchases };
}

export async function createSupplier(input: CreateSupplierInput, actorId: string, ip?: string | null) {
  const supplier = await prisma.$transaction(async (tx) => {
    const code = await nextSupplierCode(tx);
    return tx.supplier.create({
      data: {
        id: randomUUID(),
        code,
        name: input.name.trim(),
        phone: emptyToNull(input.phone),
        email: emptyToNull(input.email),
        document: emptyToNull(input.document),
        notes: emptyToNull(input.notes),
        isActive: input.isActive ?? true,
      },
    });
  });

  await writeAuditLog({
    actorId,
    action: "suppliers.create",
    entityType: "supplier",
    entityId: supplier.id,
    summary: `Alta proveedor ${supplier.code} ${supplier.name}`,
    ipAddress: ip,
  });

  return supplier;
}

export async function updateSupplier(
  id: string,
  input: UpdateSupplierInput,
  actorId: string,
  ip?: string | null,
) {
  await getSupplier(id);
  const supplier = await prisma.supplier.update({
    where: { id },
    data: {
      name: input.name?.trim(),
      phone: input.phone !== undefined ? emptyToNull(input.phone) : undefined,
      email: input.email !== undefined ? emptyToNull(input.email) : undefined,
      document: input.document !== undefined ? emptyToNull(input.document) : undefined,
      notes: input.notes !== undefined ? emptyToNull(input.notes) : undefined,
      isActive: input.isActive,
    },
  });

  await writeAuditLog({
    actorId,
    action: "suppliers.update",
    entityType: "supplier",
    entityId: supplier.id,
    summary: `Actualización proveedor ${supplier.code}`,
    ipAddress: ip,
  });

  return supplier;
}

type LedgerTx = Prisma.TransactionClient;

export async function applySupplierLedgerInTx(
  tx: LedgerTx,
  input: {
    supplierId: string;
    type: "PURCHASE_CHARGE" | "PAYMENT" | "ADJUSTMENT" | "VOID_REVERSAL";
    amount: number;
    reason: string;
    referenceType?: string | null;
    referenceId?: string | null;
    paymentMethod?: string | null;
    createdById?: string | null;
  },
) {
  const amount = roundMoney(input.amount);
  if (amount === 0) {
    throw new AppError(400, "LEDGER_AMOUNT_ZERO", "El monto del movimiento no puede ser 0");
  }

  await tx.$queryRaw`SELECT id FROM suppliers WHERE id = ${input.supplierId} FOR UPDATE`;
  const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId } });
  if (!supplier || !supplier.isActive) {
    throw new AppError(404, "SUPPLIER_NOT_FOUND", "Proveedor no encontrado o inactivo");
  }

  const balanceAfter = roundMoney(toNumber(supplier.currentBalance) + amount);
  const entry = await tx.supplierLedger.create({
    data: {
      id: randomUUID(),
      supplierId: supplier.id,
      type: input.type,
      amount: new Prisma.Decimal(amount),
      balanceAfter: new Prisma.Decimal(balanceAfter),
      reason: input.reason,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      paymentMethod: input.paymentMethod ?? null,
      createdById: input.createdById ?? null,
    },
  });

  await tx.supplier.update({
    where: { id: supplier.id },
    data: { currentBalance: new Prisma.Decimal(balanceAfter) },
  });

  return { entry, balanceAfter, supplier };
}

const purchaseInclude = {
  supplier: true,
  items: true,
} as const;

export function serializePurchase(
  purchase: {
    id: string;
    number: string;
    supplierId: string;
    status: string;
    subtotal: Prisma.Decimal;
    total: Prisma.Decimal;
    notes: string | null;
    createdById: string;
    receivedAt: Date | null;
    receivedById: string | null;
    voidedAt: Date | null;
    voidedById: string | null;
    voidReason: string | null;
    createdAt: Date;
    supplier: { id: string; code: string; name: string };
    items: Array<{
      id: string;
      productId: string;
      productName: string;
      quantity: Prisma.Decimal;
      unitCost: Prisma.Decimal;
      lineTotal: Prisma.Decimal;
      expiresAt: Date | null;
    }>;
  },
) {
  return {
    id: purchase.id,
    number: purchase.number,
    supplierId: purchase.supplierId,
    status: purchase.status,
    subtotal: toNumber(purchase.subtotal),
    total: toNumber(purchase.total),
    notes: purchase.notes,
    createdById: purchase.createdById,
    receivedAt: purchase.receivedAt,
    receivedById: purchase.receivedById,
    voidedAt: purchase.voidedAt,
    voidedById: purchase.voidedById,
    voidReason: purchase.voidReason,
    createdAt: purchase.createdAt,
    supplier: {
      id: purchase.supplier.id,
      code: purchase.supplier.code,
      name: purchase.supplier.name,
    },
    items: purchase.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      productName: i.productName,
      quantity: toNumber(i.quantity),
      unitCost: toNumber(i.unitCost),
      lineTotal: toNumber(i.lineTotal),
      expiresAt: i.expiresAt,
    })),
  };
}

export async function listPurchases(filters: {
  q?: string;
  limit?: number;
  page?: number;
  status?: string;
  supplierId?: string;
}) {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(Math.max(1, filters.limit ?? 50), 200);
  const skip = (page - 1) * limit;
  const q = filters.q?.trim();

  const where: Prisma.PurchaseWhereInput = {
    status: filters.status || undefined,
    supplierId: filters.supplierId || undefined,
    OR: q
      ? [
          { number: { contains: q } },
          { notes: { contains: q } },
          { supplier: { name: { contains: q } } },
          { supplier: { code: { contains: q } } },
        ]
      : undefined,
  };

  const [total, rows] = await Promise.all([
    prisma.purchase.count({ where }),
    prisma.purchase.findMany({
      where,
      include: purchaseInclude,
      orderBy: { createdAt: "desc" },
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

export async function getPurchase(id: string) {
  const purchase = await prisma.purchase.findUnique({
    where: { id },
    include: purchaseInclude,
  });
  if (!purchase) throw new AppError(404, "PURCHASE_NOT_FOUND", "Compra no encontrada");
  return purchase;
}

async function receivePurchaseInTx(
  tx: LedgerTx,
  purchaseId: string,
  actorId: string,
) {
  const purchase = await tx.purchase.findUnique({
    where: { id: purchaseId },
    include: { items: true, supplier: true },
  });
  if (!purchase) throw new AppError(404, "PURCHASE_NOT_FOUND", "Compra no encontrada");
  if (purchase.status === "RECEIVED") {
    throw new AppError(409, "ALREADY_RECEIVED", "La compra ya fue recibida");
  }
  if (purchase.status === "VOIDED") {
    throw new AppError(409, "PURCHASE_VOIDED", "La compra está anulada");
  }

  for (const item of purchase.items) {
    const result = await applyInventoryMovementInTx(tx, {
      productId: item.productId,
      type: "PURCHASE_IN",
      quantityChange: toNumber(item.quantity),
      unitCost: toNumber(item.unitCost),
      reason: `Recepción ${purchase.number}`,
      referenceType: "purchase",
      referenceId: purchase.id,
      expiresAt: item.expiresAt,
      createdById: actorId,
    });

    const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
    const oldCost = toNumber(product.costPrice);
    const newCost = roundMoney(result.balance.avgUnitCost);
    if (Math.abs(oldCost - newCost) > 0.009) {
      await tx.product.update({
        where: { id: item.productId },
        data: { costPrice: new Prisma.Decimal(newCost) },
      });
      await tx.productPriceHistory.create({
        data: {
          id: randomUUID(),
          productId: item.productId,
          costPrice: new Prisma.Decimal(newCost),
          salePrice: product.salePrice,
          changedBy: actorId,
          reason: `Compra ${purchase.number}`,
        },
      });
    }
  }

  await applySupplierLedgerInTx(tx, {
    supplierId: purchase.supplierId,
    type: "PURCHASE_CHARGE",
    amount: toNumber(purchase.total),
    reason: `Compra ${purchase.number}`,
    referenceType: "purchase",
    referenceId: purchase.id,
    createdById: actorId,
  });

  return tx.purchase.update({
    where: { id: purchase.id },
    data: {
      status: "RECEIVED",
      receivedAt: new Date(),
      receivedById: actorId,
    },
    include: purchaseInclude,
  });
}

export async function createPurchase(
  input: CreatePurchaseInput,
  actorId: string,
  ip?: string | null,
) {
  const supplier = await getSupplier(input.supplierId);
  if (!supplier.isActive) {
    throw new AppError(409, "SUPPLIER_INACTIVE", "El proveedor está inactivo");
  }

  const lines: Array<{
    productId: string;
    productName: string;
    quantity: number;
    unitCost: number;
    lineTotal: number;
    expiresAt: Date | null;
    salePrice: number | null;
    unitSalePrice: number | null;
    dualMode: boolean;
  }> = [];

  for (const item of input.items) {
    const product = await prisma.product.findUnique({ where: { id: item.productId } });
    if (!product || !product.isActive) {
      throw new AppError(404, "PRODUCT_NOT_FOUND", `Producto no encontrado: ${item.productId}`);
    }
    const quantity = roundQty(item.quantity);
    const unitCost = roundQty(item.unitCost);
    const salePrice =
      item.salePrice !== undefined && item.salePrice !== null
        ? roundMoney(item.salePrice)
        : null;
    const unitSalePrice =
      item.unitSalePrice !== undefined && item.unitSalePrice !== null
        ? roundMoney(item.unitSalePrice)
        : null;
    if (product.dualMode && unitSalePrice == null && salePrice != null) {
      // ok: pueden actualizar solo el precio/kg
    }
    if (!product.dualMode && unitSalePrice != null) {
      throw new AppError(
        400,
        "UNIT_SALE_NOT_ALLOWED",
        `El producto ${product.name} no es dual: no lleva precio por cuarta`,
      );
    }
    lines.push({
      productId: product.id,
      productName: product.name,
      quantity,
      unitCost,
      lineTotal: roundMoney(quantity * unitCost),
      expiresAt: item.expiresAt ?? null,
      salePrice,
      unitSalePrice,
      dualMode: product.dualMode,
    });
  }

  const subtotal = roundMoney(lines.reduce((s, l) => s + l.lineTotal, 0));
  const total = subtotal;
  const receiveNow = Boolean(input.receiveNow);
  const year = new Date().getFullYear();
  const purchaseId = randomUUID();

  const purchase = await prisma.$transaction(async (tx) => {
    const number = await nextPurchaseNumber(tx, year);
    await tx.purchase.create({
      data: {
        id: purchaseId,
        number,
        supplierId: supplier.id,
        status: "DRAFT",
        subtotal: new Prisma.Decimal(subtotal),
        total: new Prisma.Decimal(total),
        notes: emptyToNull(input.notes),
        createdById: actorId,
        items: {
          create: lines.map((line) => ({
            id: randomUUID(),
            productId: line.productId,
            productName: line.productName,
            quantity: new Prisma.Decimal(line.quantity),
            unitCost: new Prisma.Decimal(line.unitCost),
            lineTotal: new Prisma.Decimal(line.lineTotal),
            expiresAt: line.expiresAt,
          })),
        },
      },
    });

    for (const line of lines) {
      if (line.salePrice == null && line.unitSalePrice == null) continue;
      const product = await tx.product.findUniqueOrThrow({
        where: { id: line.productId },
      });
      const nextSale =
        line.salePrice != null ? line.salePrice : toNumber(product.salePrice);
      const nextUnitSale =
        line.dualMode
          ? line.unitSalePrice != null
            ? line.unitSalePrice
            : product.unitSalePrice != null
              ? toNumber(product.unitSalePrice)
              : null
          : null;
      const saleChanged =
        Math.abs(toNumber(product.salePrice) - nextSale) > 0.009 ||
        (line.dualMode &&
          Math.abs((product.unitSalePrice != null ? toNumber(product.unitSalePrice) : -1) -
            (nextUnitSale ?? -1)) > 0.009);
      if (!saleChanged) continue;
      await tx.product.update({
        where: { id: line.productId },
        data: {
          salePrice: new Prisma.Decimal(nextSale),
          unitSalePrice:
            line.dualMode && nextUnitSale != null
              ? new Prisma.Decimal(nextUnitSale)
              : product.unitSalePrice,
        },
      });
      await tx.productPriceHistory.create({
        data: {
          id: randomUUID(),
          productId: line.productId,
          costPrice: product.costPrice,
          salePrice: new Prisma.Decimal(nextSale),
          changedBy: actorId,
          reason: `Precios en compra ${number}`,
        },
      });
    }

    if (receiveNow) {
      return receivePurchaseInTx(tx, purchaseId, actorId);
    }

    return tx.purchase.findUniqueOrThrow({
      where: { id: purchaseId },
      include: purchaseInclude,
    });
  });

  await writeAuditLog({
    actorId,
    action: receiveNow ? "purchases.create_receive" : "purchases.create",
    entityType: "purchase",
    entityId: purchase.id,
    summary: `Compra ${purchase.number} ${receiveNow ? "recibida" : "borrador"} por ${total}`,
    ipAddress: ip,
  });

  return purchase;
}

export async function receivePurchase(id: string, actorId: string, ip?: string | null) {
  const purchase = await prisma.$transaction(async (tx) => receivePurchaseInTx(tx, id, actorId));

  await writeAuditLog({
    actorId,
    action: "purchases.receive",
    entityType: "purchase",
    entityId: purchase.id,
    summary: `Recepción compra ${purchase.number}`,
    ipAddress: ip,
  });

  return purchase;
}

export async function voidPurchase(
  id: string,
  input: VoidPurchaseInput,
  actorId: string,
  ip?: string | null,
) {
  const purchase = await getPurchase(id);
  if (purchase.status === "VOIDED") {
    throw new AppError(409, "ALREADY_VOIDED", "La compra ya está anulada");
  }
  if (purchase.status === "DRAFT") {
    const voidedDraft = await prisma.purchase.update({
      where: { id },
      data: {
        status: "VOIDED",
        voidedAt: new Date(),
        voidedById: actorId,
        voidReason: input.reason,
      },
      include: purchaseInclude,
    });
    await writeAuditLog({
      actorId,
      action: "purchases.void",
      entityType: "purchase",
      entityId: id,
      summary: `Anulación borrador ${purchase.number}: ${input.reason}`,
      ipAddress: ip,
    });
    return voidedDraft;
  }

  const result = await prisma.$transaction(async (tx) => {
    const movements = await tx.inventoryMovement.findMany({
      where: {
        referenceType: "purchase",
        referenceId: purchase.id,
        quantityChange: { gt: 0 },
      },
    });
    for (const movement of movements) {
      await applyInventoryMovementInTx(tx, {
        productId: movement.productId,
        type: "RETURN_OUT",
        quantityChange: -toNumber(movement.quantityChange),
        unitCost: toNumber(movement.unitCost),
        reason: `Anulación ${purchase.number}: ${input.reason}`,
        referenceType: "purchase_void",
        referenceId: purchase.id,
        allowNegative: true,
        createdById: actorId,
      });
    }

    await applySupplierLedgerInTx(tx, {
      supplierId: purchase.supplierId,
      type: "VOID_REVERSAL",
      amount: -toNumber(purchase.total),
      reason: `Anulación ${purchase.number}: ${input.reason}`,
      referenceType: "purchase_void",
      referenceId: purchase.id,
      createdById: actorId,
    });

    return tx.purchase.update({
      where: { id: purchase.id },
      data: {
        status: "VOIDED",
        voidedAt: new Date(),
        voidedById: actorId,
        voidReason: input.reason,
      },
      include: purchaseInclude,
    });
  });

  await writeAuditLog({
    actorId,
    action: "purchases.void",
    entityType: "purchase",
    entityId: purchase.id,
    summary: `Anulación compra ${purchase.number}: ${input.reason}`,
    ipAddress: ip,
  });

  return result;
}

export async function registerSupplierPayment(
  supplierId: string,
  input: SupplierPaymentInput,
  actorId: string,
  ip?: string | null,
) {
  const amount = roundMoney(input.amount);
  const supplier = await getSupplier(supplierId);
  if (toNumber(supplier.currentBalance) <= 0) {
    throw new AppError(409, "NO_BALANCE", "El proveedor no tiene saldo pendiente");
  }
  if (amount - toNumber(supplier.currentBalance) > 0.009) {
    throw new AppError(400, "PAYMENT_TOO_HIGH", "El pago supera el saldo deudor");
  }

  const methods = await prisma.paymentMethod.findMany({ where: { isActive: true } });
  const method = methods.find((m) => m.code === input.paymentMethodCode);
  if (!method || method.code === "ACCOUNT") {
    throw new AppError(400, "PAYMENT_METHOD_INVALID", "Medio de pago inválido");
  }

  const registerInCash = Boolean(input.registerInCash && method.isCash);
  if (registerInCash) {
    const shift = await getOpenShift();
    if (!shift) {
      throw new AppError(409, "NO_OPEN_SHIFT", "No hay turno de caja abierto para registrar el efectivo");
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const applied = await applySupplierLedgerInTx(tx, {
      supplierId,
      type: "PAYMENT",
      amount: -amount,
      reason: input.notes?.trim() || `Pago ${method.name}`,
      referenceType: "supplier_payment",
      paymentMethod: method.code,
      createdById: actorId,
    });

    if (registerInCash) {
      const shift = await tx.cashShift.findFirst({
        where: { status: "OPEN" },
        orderBy: { openedAt: "desc" },
      });
      if (!shift) {
        throw new AppError(409, "NO_OPEN_SHIFT", "No hay turno de caja abierto");
      }
      await tx.cashMovement.create({
        data: {
          id: randomUUID(),
          shiftId: shift.id,
          type: "CASH_OUT",
          amount: new Prisma.Decimal(-amount),
          reason: `Pago proveedor ${supplier.code}: ${supplier.name}`,
          referenceType: "supplier_ledger",
          referenceId: applied.entry.id,
          createdById: actorId,
        },
      });
    }

    return applied;
  });

  await writeAuditLog({
    actorId,
    action: "suppliers.payment",
    entityType: "supplier",
    entityId: supplierId,
    summary: `Pago ${amount} a ${supplier.code} vía ${method.code}`,
    metadata: { amount, method: method.code, balanceAfter: result.balanceAfter },
    ipAddress: ip,
  });

  return result;
}

export async function adjustSupplierBalance(
  supplierId: string,
  input: SupplierAdjustmentInput,
  actorId: string,
  ip?: string | null,
) {
  const amount = roundMoney(input.amount);
  const result = await prisma.$transaction(async (tx) =>
    applySupplierLedgerInTx(tx, {
      supplierId,
      type: "ADJUSTMENT",
      amount,
      reason: input.reason,
      referenceType: "supplier_adjustment",
      createdById: actorId,
    }),
  );

  await writeAuditLog({
    actorId,
    action: "suppliers.adjustment",
    entityType: "supplier",
    entityId: supplierId,
    summary: `Ajuste proveedor ${amount}: ${input.reason}`,
    ipAddress: ip,
  });

  return result;
}

export function serializeLedger(
  rows: Array<{
    id: string;
    type: string;
    amount: Prisma.Decimal;
    balanceAfter: Prisma.Decimal;
    reason: string;
    referenceType: string | null;
    referenceId: string | null;
    paymentMethod: string | null;
    createdById: string | null;
    createdAt: Date;
  }>,
) {
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    amount: toNumber(r.amount),
    balanceAfter: toNumber(r.balanceAfter),
    reason: r.reason,
    referenceType: r.referenceType,
    referenceId: r.referenceId,
    paymentMethod: r.paymentMethod,
    createdById: r.createdById,
    createdAt: r.createdAt,
  }));
}
