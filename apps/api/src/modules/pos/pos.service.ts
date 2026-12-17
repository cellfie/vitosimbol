import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type {
  AddSalePaymentInput,
  CreatePosSaleInput,
  FulfillmentStatus,
  PosSaleItemInput,
  PosSalePaymentInput,
  SalePaymentStatus,
  UpdateFulfillmentInput,
  UpdateSaleDetailsInput,
  VoidPosSaleInput,
  VoidSalePaymentInput,
} from "@cabana/shared";
import { FULFILLMENT_STATUS_TRANSITIONS, roundMoney, roundQty } from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";
import { applyInventoryMovementInTx } from "../inventory/inventory.engine.js";
export { getOpenShift, openCashShift } from "../cash/cash.service.js";
import { getOpenShift } from "../cash/cash.service.js";
import {
  applyCustomerLedgerInTx,
  assertCustomerCanCharge,
} from "../customers/customers.service.js";

export async function listPaymentMethods() {
  return prisma.paymentMethod.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
  });
}

async function nextSaleNumber(tx: Prisma.TransactionClient, year: number) {
  const existing = await tx.saleSequence.findUnique({ where: { year } });
  let next = 1;
  if (!existing) {
    await tx.saleSequence.create({ data: { year, lastNumber: 1 } });
  } else {
    next = existing.lastNumber + 1;
    await tx.saleSequence.update({
      where: { year },
      data: { lastNumber: next },
    });
  }
  return `V-${year}-${String(next).padStart(6, "0")}`;
}

type BuiltModifier = {
  kind: "EXTRA";
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unitLabel: string;
  unitPrice: number;
  lineTotal: number;
  unitCost: number;
  lineCost: number;
  notes: string | null;
};

type BuiltLine = {
  productId: string;
  brandId: string;
  brandName: string;
  productName: string;
  itemType: string;
  sandwichRecipeId: string | null;
  sandwichMode: string | null;
  quantity: number;
  unitLabel: string;
  unitPrice: number;
  lineSubtotal: number;
  discountAmount: number;
  lineTotal: number;
  unitCost: number;
  lineCost: number;
  notes: string | null;
  modifiers: BuiltModifier[];
  inventoryActions: Array<{
    productId: string;
    productName?: string;
    quantityOut: number;
    intactUnitsOut?: number;
    type: "SALE_OUT" | "SANDWICH_CONSUME";
    reason: string;
  }>;
  /** ID preasignado para vincular snapshot sin ambigüedad */
  saleItemId: string;
  sandwichSnapshot: null | {
    recipeId: string;
    recipeName: string;
    mode: "MADE_TO_ORDER";
    quantity: number;
    unitCost: number;
    salePrice: number;
    items: Array<{
      ingredientId: string;
      ingredientName: string;
      source: "RECIPE" | "EXTRA";
      quantityUsed: number;
      unitCost: number;
      lineCost: number;
    }>;
  };
};

async function buildSaleLine(item: PosSaleItemInput): Promise<BuiltLine> {
  const product = await prisma.product.findUnique({
    where: { id: item.productId },
    include: {
      brand: true,
      baseUnit: true,
      inventoryBalance: true,
      sandwichRecipe: {
        include: {
          items: {
            include: {
              ingredient: {
                include: { inventoryBalance: true, baseUnit: true },
              },
            },
            orderBy: { sortOrder: "asc" },
          },
        },
      },
    },
  });
  if (!product || !product.isActive) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado o inactivo");
  }

  const saleMode = item.saleMode ?? "WEIGHT";
  const dualUnitSale = product.dualMode && saleMode === "UNIT";

  if (saleMode === "UNIT" && !product.dualMode) {
    throw new AppError(
      400,
      "NOT_DUAL_MODE",
      "Este producto no admite venta por unidad intacta",
    );
  }
  if (dualUnitSale && (product.unitWeight == null || toNumber(product.unitWeight) <= 0)) {
    throw new AppError(
      400,
      "UNIT_WEIGHT_REQUIRED",
      "El producto no tiene peso por unidad configurado",
    );
  }

  const unitWeight = product.unitWeight != null ? toNumber(product.unitWeight) : 0;

  let qtyInBase: number;
  let billedQty: number;
  let unitPrice: number;
  let unitLabel: string;

  if (dualUnitSale) {
    billedQty = roundQty(item.quantity);
    qtyInBase = roundQty(billedQty * unitWeight);
    const configuredUnitPrice =
      product.unitSalePrice != null ? toNumber(product.unitSalePrice) : null;
    unitPrice =
      item.unitPrice !== undefined
        ? roundMoney(item.unitPrice)
        : configuredUnitPrice != null
          ? roundMoney(configuredUnitPrice)
          : roundMoney(toNumber(product.salePrice) * unitWeight);
    unitLabel = "u";
  } else {
    qtyInBase = roundQty(item.quantity);
    billedQty = qtyInBase;
    unitPrice =
      item.unitPrice !== undefined
        ? roundMoney(item.unitPrice)
        : roundMoney(toNumber(product.salePrice));
    unitLabel = product.baseUnit.symbol;
  }

  let itemType = item.itemType ?? "PRODUCT";
  let sandwichRecipeId = item.sandwichRecipeId ?? null;
  let sandwichMode = item.sandwichMode ?? null;
  const inventoryActions: BuiltLine["inventoryActions"] = [];
  const modifiers: BuiltModifier[] = [];
  let sandwichSnapshot: BuiltLine["sandwichSnapshot"] = null;
  let unitCost = product.inventoryBalance
    ? toNumber(product.inventoryBalance.avgUnitCost)
    : toNumber(product.costPrice);
  let lineCost = roundMoney(unitCost * qtyInBase);

  if (product.sandwichRecipe) {
    sandwichRecipeId = product.sandwichRecipe.id;
    itemType = "SANDWICH_MADE_TO_ORDER";
    sandwichMode = "MADE_TO_ORDER";
  }

  if (itemType === "SANDWICH_MADE_TO_ORDER") {
    const recipe = product.sandwichRecipe;
    if (!recipe) {
      throw new AppError(400, "NOT_A_SANDWICH", "El producto no tiene receta de sándwich");
    }
    const overrideMap = new Map(
      (item.sandwichOverrides ?? []).map((o) => [o.ingredientId, o.quantity]),
    );
    const snapItems: NonNullable<BuiltLine["sandwichSnapshot"]>["items"] = [];
    let ingredientCost = 0;

    for (const recipeItem of recipe.items) {
      const perSandwich = overrideMap.has(recipeItem.ingredientId)
        ? roundQty(overrideMap.get(recipeItem.ingredientId)!)
        : toNumber(recipeItem.quantity);
      const quantityUsed = roundQty(perSandwich * billedQty);
      const ingUnitCost = recipeItem.ingredient.inventoryBalance
        ? toNumber(recipeItem.ingredient.inventoryBalance.avgUnitCost)
        : toNumber(recipeItem.ingredient.costPrice);
      const ingLineCost = roundMoney(quantityUsed * ingUnitCost);
      ingredientCost = roundMoney(ingredientCost + ingLineCost);
      snapItems.push({
        ingredientId: recipeItem.ingredientId,
        ingredientName: recipeItem.ingredient.name,
        source: "RECIPE",
        quantityUsed,
        unitCost: roundQty(ingUnitCost),
        lineCost: ingLineCost,
      });
      inventoryActions.push({
        productId: recipeItem.ingredientId,
        productName: recipeItem.ingredient.name,
        quantityOut: quantityUsed,
        type: "SANDWICH_CONSUME",
        reason: `Venta sándwich: ${recipe.name}`,
      });
    }

    let extrasChargePerUnit = 0;
    let extrasCostPerUnit = 0;
    const extrasInput = item.sandwichExtras ?? [];
    if (extrasInput.length > 0) {
      const extraIds = [...new Set(extrasInput.map((e) => e.ingredientId))];
      const extraProducts = await prisma.product.findMany({
        where: { id: { in: extraIds }, isActive: true },
        include: {
          baseUnit: true,
          inventoryBalance: true,
          sandwichRecipe: { select: { id: true } },
        },
      });
      const byId = new Map(extraProducts.map((p) => [p.id, p]));

      for (const extra of extrasInput) {
        const ing = byId.get(extra.ingredientId);
        if (!ing) {
          throw new AppError(
            400,
            "EXTRA_INGREDIENT_NOT_FOUND",
            "Ingrediente extra no encontrado o inactivo",
          );
        }
        if (ing.sandwichRecipe) {
          throw new AppError(
            400,
            "EXTRA_CANNOT_BE_SANDWICH",
            `“${ing.name}” no se puede usar como extra de otro sándwich`,
          );
        }
        const qtyPerUnit = roundQty(extra.quantity);
        const chargeUnitPrice =
          extra.unitPrice !== undefined
            ? roundMoney(extra.unitPrice)
            : roundMoney(toNumber(ing.salePrice));
        const chargePerSandwich = roundMoney(qtyPerUnit * chargeUnitPrice);
        const ingUnitCost = ing.inventoryBalance
          ? toNumber(ing.inventoryBalance.avgUnitCost)
          : toNumber(ing.costPrice);
        const costPerSandwich = roundMoney(qtyPerUnit * ingUnitCost);
        const quantityUsed = roundQty(qtyPerUnit * billedQty);
        const ingLineCost = roundMoney(quantityUsed * ingUnitCost);

        extrasChargePerUnit = roundMoney(extrasChargePerUnit + chargePerSandwich);
        extrasCostPerUnit = roundMoney(extrasCostPerUnit + costPerSandwich);

        modifiers.push({
          kind: "EXTRA",
          ingredientId: ing.id,
          ingredientName: ing.name,
          quantity: roundQty(qtyPerUnit * billedQty),
          unitLabel: ing.baseUnit.symbol,
          unitPrice: chargeUnitPrice,
          lineTotal: roundMoney(chargePerSandwich * billedQty),
          unitCost: roundQty(ingUnitCost),
          lineCost: ingLineCost,
          notes: extra.notes ?? null,
        });

        snapItems.push({
          ingredientId: ing.id,
          ingredientName: `${ing.name} (extra)`,
          source: "EXTRA",
          quantityUsed,
          unitCost: roundQty(ingUnitCost),
          lineCost: ingLineCost,
        });
        inventoryActions.push({
          productId: ing.id,
          productName: ing.name,
          quantityOut: quantityUsed,
          type: "SANDWICH_CONSUME",
          reason: `Extra sándwich “${recipe.name}”: ${ing.name}`,
        });
      }
    }

    // Precio del sándwich: receta + extras (servidor). El unitPrice del cliente se ignora si hay extras.
    const recipeUnitPrice = roundMoney(toNumber(recipe.finalPrice));
    if (extrasChargePerUnit > 0 || item.unitPrice === undefined) {
      unitPrice = roundMoney(recipeUnitPrice + extrasChargePerUnit);
    }

    const recipeExtraCost = roundMoney(toNumber(recipe.extraCost) * billedQty);
    lineCost = roundMoney(
      ingredientCost + recipeExtraCost + roundMoney(extrasCostPerUnit * billedQty),
    );
    unitCost = billedQty > 0 ? roundQty(lineCost / billedQty) : 0;

    const lineSubtotalSandwich = roundMoney(unitPrice * billedQty);
    const discountAmountSandwich = roundMoney(
      Math.min(item.discountAmount ?? 0, lineSubtotalSandwich),
    );
    const lineTotalSandwich = roundMoney(lineSubtotalSandwich - discountAmountSandwich);

    sandwichSnapshot = {
      recipeId: recipe.id,
      recipeName: recipe.name,
      mode: "MADE_TO_ORDER",
      quantity: billedQty,
      unitCost,
      salePrice: lineTotalSandwich,
      items: snapItems,
    };

    const notesFromExtras =
      modifiers.length > 0
        ? modifiers
            .map((m) => {
              const perUnitQty = billedQty > 0 ? roundQty(m.quantity / billedQty) : m.quantity;
              return `+${perUnitQty} ${m.unitLabel} ${m.ingredientName}`;
            })
            .join(" · ")
            .slice(0, 255)
        : null;

    return {
      productId: product.id,
      brandId: product.brandId,
      brandName: product.brand.name,
      productName: product.name,
      itemType,
      sandwichRecipeId,
      sandwichMode,
      quantity: billedQty,
      unitLabel,
      unitPrice,
      lineSubtotal: lineSubtotalSandwich,
      discountAmount: discountAmountSandwich,
      lineTotal: lineTotalSandwich,
      unitCost: roundQty(unitCost),
      lineCost,
      notes: item.notes?.trim() || notesFromExtras,
      modifiers,
      inventoryActions,
      sandwichSnapshot,
      saleItemId: randomUUID(),
    };
  }

  if (dualUnitSale) {
    inventoryActions.push({
      productId: product.id,
      quantityOut: 0,
      intactUnitsOut: billedQty,
      type: "SALE_OUT",
      reason: `Venta por unidad: ${product.name}`,
    });
  } else {
    inventoryActions.push({
      productId: product.id,
      quantityOut: qtyInBase,
      type: "SALE_OUT",
      reason: `Venta ${product.name}`,
    });
  }

  const lineSubtotal = roundMoney(unitPrice * billedQty);
  const discountAmount = roundMoney(Math.min(item.discountAmount ?? 0, lineSubtotal));
  const lineTotal = roundMoney(lineSubtotal - discountAmount);

  return {
    productId: product.id,
    brandId: product.brandId,
    brandName: product.brand.name,
    productName: product.name,
    itemType,
    sandwichRecipeId,
    sandwichMode,
    quantity: billedQty,
    unitLabel,
    unitPrice,
    lineSubtotal,
    discountAmount,
    lineTotal,
    unitCost: roundQty(unitCost),
    lineCost,
    notes: item.notes ?? null,
    modifiers: [],
    inventoryActions,
    sandwichSnapshot,
    saleItemId: randomUUID(),
  };
}

type PaymentMethodRecord = Awaited<ReturnType<typeof listPaymentMethods>>[number];

type PaymentRow = {
  paymentMethodId: string;
  method: PaymentMethodRecord;
  amount: number;
  tenderedAmount: number | null;
  changeAmount: number | null;
  status: string;
  notes: string | null;
};

function confirmedPaidTotal(
  payments: Array<{ amount: Prisma.Decimal | number; status: string }>,
): number {
  return roundMoney(
    payments
      .filter((p) => p.status === "CONFIRMED")
      .reduce((s, p) => s + toNumber(p.amount), 0),
  );
}

/** Montos que todavía ocupan cupo del total (no anulados). */
function allocatedPaymentTotal(
  payments: Array<{ amount: Prisma.Decimal | number; status: string }>,
): number {
  return roundMoney(
    payments
      .filter((p) => p.status !== "VOIDED")
      .reduce((s, p) => s + toNumber(p.amount), 0),
  );
}

function derivePaymentStatus(total: number, confirmedPaid: number): SalePaymentStatus {
  if (confirmedPaid + 0.009 >= total) return "PAID";
  if (confirmedPaid > 0.009) return "PARTIAL";
  return "UNPAID";
}

function buildPaymentRows(
  payments: PosSalePaymentInput[],
  methodByCode: Map<string, PaymentMethodRecord>,
): PaymentRow[] {
  return payments.map((p) => {
    const method = methodByCode.get(p.paymentMethodCode);
    if (!method) {
      throw new AppError(400, "PAYMENT_METHOD_INVALID", `Medio de pago inválido: ${p.paymentMethodCode}`);
    }
    // Al seleccionar un medio se asume cobrado (sin confirmación digital manual).
    const status = "CONFIRMED";

    const tendered = p.tenderedAmount != null ? roundMoney(p.tenderedAmount) : null;
    let change: number | null = null;
    if (method.isCash) {
      const tender = tendered ?? p.amount;
      if (tender + 0.001 < p.amount) {
        throw new AppError(400, "CASH_TENDER_LOW", "El efectivo recibido es menor al monto a cobrar");
      }
      change = roundMoney(tender - p.amount);
    }

    return {
      paymentMethodId: method.id,
      method,
      amount: roundMoney(p.amount),
      tenderedAmount: tendered,
      changeAmount: change,
      status,
      notes: p.notes ?? null,
    };
  });
}

/** Movimientos de caja (efectivo) y libro de cuenta corriente para pagos ya persistidos. */
async function applyPaymentEffectsInTx(
  tx: Prisma.TransactionClient,
  args: {
    rows: PaymentRow[];
    saleId: string;
    saleNumber: string;
    shiftId: string | null;
    customerId: string | null;
    actorId: string;
  },
) {
  for (const p of args.rows) {
    if (p.method.isCash && p.status === "CONFIRMED") {
      if (!args.shiftId) {
        throw new AppError(409, "NO_OPEN_SHIFT", "Abrí un turno de caja para cobrar en efectivo");
      }
      await tx.cashMovement.create({
        data: {
          id: randomUUID(),
          shiftId: args.shiftId,
          type: "SALE_IN",
          amount: new Prisma.Decimal(p.amount),
          reason: `Venta ${args.saleNumber}`,
          referenceType: "sale",
          referenceId: args.saleId,
          createdById: args.actorId,
        },
      });
    }
    if (p.method.code === "ACCOUNT" && args.customerId) {
      await applyCustomerLedgerInTx(tx, {
        customerId: args.customerId,
        type: "SALE_CHARGE",
        amount: p.amount,
        reason: `Venta ${args.saleNumber}`,
        referenceType: "sale",
        referenceId: args.saleId,
        paymentMethod: "ACCOUNT",
        createdById: args.actorId,
      });
    }
  }
}

function serializeSale(
  sale: {
    id: string;
    number: string;
    cashShiftId: string | null;
    customerId: string | null;
    status: string;
    saleKind: string;
    channel: string | null;
    fulfillmentStatus: string | null;
    paymentStatus: string;
    phone: string | null;
    address: string | null;
    inventoryCommittedAt: Date | null;
    subtotal: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    surchargeAmount: Prisma.Decimal;
    total: Prisma.Decimal;
    costTotal: Prisma.Decimal;
    customerName: string | null;
    notes: string | null;
    createdById: string;
    voidedAt: Date | null;
    voidedById: string | null;
    voidReason: string | null;
    createdAt: Date;
    items: Array<{
      id: string;
      productId: string;
      brandId: string;
      brandName: string;
      productName: string;
      itemType: string;
      sandwichRecipeId: string | null;
      sandwichMode: string | null;
      quantity: Prisma.Decimal;
      unitLabel: string;
      unitPrice: Prisma.Decimal;
      lineSubtotal: Prisma.Decimal;
      discountAmount: Prisma.Decimal;
      lineTotal: Prisma.Decimal;
      unitCost: Prisma.Decimal;
      lineCost: Prisma.Decimal;
      notes: string | null;
      modifiers?: Array<{
        id: string;
        kind: string;
        ingredientId: string | null;
        ingredientName: string;
        quantity: Prisma.Decimal;
        unitLabel: string;
        unitPrice: Prisma.Decimal;
        lineTotal: Prisma.Decimal;
        unitCost: Prisma.Decimal;
        lineCost: Prisma.Decimal;
        notes: string | null;
      }>;
    }>;
    payments: Array<{
      id: string;
      amount: Prisma.Decimal;
      tenderedAmount: Prisma.Decimal | null;
      changeAmount: Prisma.Decimal | null;
      status: string;
      notes: string | null;
      paymentMethod: { id: string; code: string; name: string; isCash: boolean };
    }>;
  },
  includeSensitive: boolean,
) {
  return {
    id: sale.id,
    number: sale.number,
    cashShiftId: sale.cashShiftId,
    customerId: sale.customerId,
    status: sale.status,
    saleKind: sale.saleKind,
    channel: sale.channel,
    fulfillmentStatus: sale.fulfillmentStatus,
    paymentStatus: sale.paymentStatus,
    phone: sale.phone,
    address: sale.address,
    inventoryCommittedAt: sale.inventoryCommittedAt,
    paidAmount: confirmedPaidTotal(sale.payments),
    balanceDue: roundMoney(
      Math.max(0, toNumber(sale.total) - confirmedPaidTotal(sale.payments)),
    ),
    subtotal: toNumber(sale.subtotal),
    discountAmount: toNumber(sale.discountAmount),
    surchargeAmount: toNumber(sale.surchargeAmount),
    total: toNumber(sale.total),
    costTotal: includeSensitive ? toNumber(sale.costTotal) : undefined,
    customerName: sale.customerName,
    notes: sale.notes,
    createdById: sale.createdById,
    voidedAt: sale.voidedAt,
    voidedById: sale.voidedById,
    voidReason: sale.voidReason,
    createdAt: sale.createdAt,
    items: sale.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      brandId: item.brandId,
      brandName: item.brandName,
      productName: item.productName,
      itemType: item.itemType,
      sandwichRecipeId: item.sandwichRecipeId,
      sandwichMode: item.sandwichMode,
      quantity: toNumber(item.quantity),
      unitLabel: item.unitLabel,
      unitPrice: toNumber(item.unitPrice),
      lineSubtotal: toNumber(item.lineSubtotal),
      discountAmount: toNumber(item.discountAmount),
      lineTotal: toNumber(item.lineTotal),
      unitCost: includeSensitive ? toNumber(item.unitCost) : undefined,
      lineCost: includeSensitive ? toNumber(item.lineCost) : undefined,
      notes: item.notes,
      modifiers: (item.modifiers ?? []).map((m) => ({
        id: m.id,
        kind: m.kind,
        ingredientId: m.ingredientId,
        ingredientName: m.ingredientName,
        quantity: toNumber(m.quantity),
        unitLabel: m.unitLabel,
        unitPrice: toNumber(m.unitPrice),
        lineTotal: toNumber(m.lineTotal),
        unitCost: includeSensitive ? toNumber(m.unitCost) : undefined,
        lineCost: includeSensitive ? toNumber(m.lineCost) : undefined,
        notes: m.notes,
      })),
    })),
    payments: sale.payments.map((p) => ({
      id: p.id,
      amount: toNumber(p.amount),
      tenderedAmount: p.tenderedAmount != null ? toNumber(p.tenderedAmount) : null,
      changeAmount: p.changeAmount != null ? toNumber(p.changeAmount) : null,
      status: p.status,
      notes: p.notes,
      paymentMethod: p.paymentMethod,
    })),
  };
}

const saleInclude = {
  items: {
    include: {
      modifiers: true,
    },
  },
  customer: { select: { id: true, phone: true, name: true } },
  payments: {
    include: {
      paymentMethod: { select: { id: true, code: true, name: true, isCash: true } },
    },
  },
} as const;

export async function createSale(
  input: CreatePosSaleInput,
  actorId: string,
  ip?: string | null,
) {
  if (input.idempotencyKey) {
    const existing = await prisma.sale.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: saleInclude,
    });
    if (existing) return existing;
  }

  const shift = await getOpenShift();
  if (!shift) {
    throw new AppError(409, "NO_OPEN_SHIFT", "Abrí un turno de caja antes de vender");
  }

  const methods = await listPaymentMethods();
  const methodByCode = new Map(methods.map((m) => [m.code, m]));

  const lines: BuiltLine[] = [];
  for (const item of input.items) {
    lines.push(await buildSaleLine(item));
  }

  const itemsSubtotal = roundMoney(lines.reduce((s, l) => s + l.lineSubtotal, 0));
  const itemsDiscounts = roundMoney(lines.reduce((s, l) => s + l.discountAmount, 0));
  const cartDiscount = roundMoney(input.discountAmount ?? 0);
  const cartSurcharge = roundMoney(input.surchargeAmount ?? 0);
  if (cartDiscount > 0 && cartSurcharge > 0) {
    throw new AppError(
      400,
      "DISCOUNT_SURCHARGE_CONFLICT",
      "No se puede aplicar descuento e interés a la vez",
    );
  }
  const subtotal = roundMoney(itemsSubtotal - itemsDiscounts);
  const total = roundMoney(Math.max(0, subtotal - cartDiscount + cartSurcharge));
  const costTotal = roundMoney(lines.reduce((s, l) => s + l.lineCost, 0));

  const { getOperationalLimits } = await import("../settings/settings.service.js");
  const limits = await getOperationalLimits();
  const discountBase = itemsSubtotal > 0 ? itemsSubtotal : 0;
  const totalDiscount = roundMoney(itemsDiscounts + cartDiscount);
  const discountPercent =
    discountBase > 0 ? roundMoney((totalDiscount / discountBase) * 100) : 0;
  if (discountPercent - toNumber(limits.maxDiscountPercent) > 0.009) {
    throw new AppError(
      400,
      "DISCOUNT_LIMIT",
      `El descuento (${discountPercent}%) supera el máximo configurado (${toNumber(limits.maxDiscountPercent)}%)`,
    );
  }
  if (!limits.allowSalesBelowCost && costTotal > 0 && total + 0.009 < costTotal) {
    throw new AppError(
      400,
      "SALE_BELOW_COST",
      "La venta quedaría bajo costo. Activá la regla en Configuración o ajustá precios.",
    );
  }

  const saleKind = input.saleKind ?? "COUNTER";
  const isOrder = saleKind === "ORDER";

  if (isOrder) {
    if (!input.channel) {
      throw new AppError(400, "CHANNEL_REQUIRED", "El pedido requiere canal (retiro o delivery)");
    }
    if (!input.customerName?.trim()) {
      throw new AppError(400, "CUSTOMER_NAME_REQUIRED", "El pedido requiere nombre de cliente");
    }
    if (input.channel === "DELIVERY" && !input.address?.trim()) {
      throw new AppError(400, "DELIVERY_ADDRESS_REQUIRED", "El pedido delivery requiere dirección");
    }
  }

  const paySum = roundMoney(input.payments.reduce((s, p) => s + p.amount, 0));
  if (paySum - total > 0.009) {
    throw new AppError(
      400,
      "PAYMENT_EXCEEDS_TOTAL",
      `La suma de pagos (${paySum}) supera el total (${total})`,
    );
  }
  if (!isOrder && Math.abs(paySum - total) > 0.009) {
    throw new AppError(
      400,
      "PAYMENT_MISMATCH",
      `La suma de pagos (${paySum}) no coincide con el total (${total})`,
    );
  }

  const paymentRows = buildPaymentRows(input.payments, methodByCode);
  const paymentStatus: SalePaymentStatus = isOrder
    ? derivePaymentStatus(
        total,
        roundMoney(paymentRows.filter((p) => p.status === "CONFIRMED").reduce((s, p) => s + p.amount, 0)),
      )
    : "PAID";

  const accountTotal = roundMoney(
    paymentRows.filter((p) => p.method.code === "ACCOUNT").reduce((s, p) => s + p.amount, 0),
  );
  const customerId: string | null = input.customerId ?? null;
  let customerName = input.customerName ?? null;
  if (accountTotal > 0) {
    if (!customerId) {
      throw new AppError(400, "CUSTOMER_REQUIRED", "La venta en cuenta corriente requiere un cliente");
    }
    const customer = await assertCustomerCanCharge(customerId, accountTotal);
    customerName = customerName || customer.name;
  } else if (customerId) {
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer || !customer.isActive) {
      throw new AppError(404, "CUSTOMER_NOT_FOUND", "Cliente no encontrado o inactivo");
    }
    customerName = customerName || customer.name;
  }

  const year = new Date().getFullYear();
  const saleId = randomUUID();

  const sale = await prisma.$transaction(async (tx) => {
    const number = await nextSaleNumber(tx, year);

    for (const line of lines) {
      for (const action of line.inventoryActions) {
        const intactOut = action.intactUnitsOut ?? 0;
        try {
          await applyInventoryMovementInTx(tx, {
            productId: action.productId,
            type: action.type,
            quantityChange: action.quantityOut ? -action.quantityOut : 0,
            intactUnitsChange: intactOut ? -intactOut : 0,
            reason: action.reason,
            referenceType: "sale",
            referenceId: saleId,
            allowNegative: Boolean(input.allowNegativeStock),
            createdById: actorId,
          });
        } catch (error) {
          if (
            error instanceof AppError &&
            error.code === "INSUFFICIENT_STOCK" &&
            action.productName
          ) {
            throw new AppError(
              409,
              "INSUFFICIENT_STOCK",
              `Stock insuficiente de “${action.productName}” para el sándwich “${line.productName}”.`,
            );
          }
          throw error;
        }
      }
    }

    const created = await tx.sale.create({
      data: {
        id: saleId,
        number,
        cashShiftId: shift.id,
        customerId,
        status: isOrder ? "OPEN" : "COMPLETED",
        saleKind,
        channel: isOrder ? input.channel ?? null : null,
        fulfillmentStatus: isOrder ? "PENDING" : null,
        paymentStatus,
        phone: isOrder ? input.phone?.trim() || null : null,
        address: isOrder && input.channel === "DELIVERY" ? input.address?.trim() || null : null,
        inventoryCommittedAt: new Date(),
        subtotal: new Prisma.Decimal(subtotal),
        discountAmount: new Prisma.Decimal(cartDiscount),
        surchargeAmount: new Prisma.Decimal(cartSurcharge),
        total: new Prisma.Decimal(total),
        costTotal: new Prisma.Decimal(costTotal),
        customerName,
        notes: input.notes ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        createdById: actorId,
        items: {
          create: lines.map((line) => ({
            id: line.saleItemId,
            productId: line.productId,
            brandId: line.brandId,
            brandName: line.brandName,
            productName: line.productName,
            itemType: line.itemType,
            sandwichRecipeId: line.sandwichRecipeId,
            sandwichMode: line.sandwichMode,
            quantity: new Prisma.Decimal(line.quantity),
            unitLabel: line.unitLabel,
            unitPrice: new Prisma.Decimal(line.unitPrice),
            lineSubtotal: new Prisma.Decimal(line.lineSubtotal),
            discountAmount: new Prisma.Decimal(line.discountAmount),
            lineTotal: new Prisma.Decimal(line.lineTotal),
            unitCost: new Prisma.Decimal(line.unitCost),
            lineCost: new Prisma.Decimal(line.lineCost),
            notes: line.notes,
            modifiers: {
              create: line.modifiers.map((m) => ({
                id: randomUUID(),
                kind: m.kind,
                ingredientId: m.ingredientId,
                ingredientName: m.ingredientName,
                quantity: new Prisma.Decimal(m.quantity),
                unitLabel: m.unitLabel,
                unitPrice: new Prisma.Decimal(m.unitPrice),
                lineTotal: new Prisma.Decimal(m.lineTotal),
                unitCost: new Prisma.Decimal(m.unitCost),
                lineCost: new Prisma.Decimal(m.lineCost),
                notes: m.notes,
              })),
            },
          })),
        },
        payments: {
          create: paymentRows.map((p) => ({
            id: randomUUID(),
            paymentMethodId: p.paymentMethodId,
            amount: new Prisma.Decimal(p.amount),
            tenderedAmount:
              p.tenderedAmount != null ? new Prisma.Decimal(p.tenderedAmount) : null,
            changeAmount: p.changeAmount != null ? new Prisma.Decimal(p.changeAmount) : null,
            status: p.status,
            notes: p.notes,
          })),
        },
      },
      include: saleInclude,
    });

    for (const line of lines) {
      if (!line.sandwichSnapshot) continue;
      await tx.sandwichSaleSnapshot.create({
        data: {
          id: randomUUID(),
          recipeId: line.sandwichSnapshot.recipeId,
          recipeName: line.sandwichSnapshot.recipeName,
          mode: line.sandwichSnapshot.mode,
          quantity: new Prisma.Decimal(line.sandwichSnapshot.quantity),
          unitCost: new Prisma.Decimal(line.sandwichSnapshot.unitCost),
          salePrice: new Prisma.Decimal(line.sandwichSnapshot.salePrice),
          referenceType: "sale_item",
          referenceId: line.saleItemId,
          createdById: actorId,
          items: {
            create: line.sandwichSnapshot.items.map((si) => ({
              id: randomUUID(),
              ingredientId: si.ingredientId,
              ingredientName: si.ingredientName,
              source: si.source,
              quantityUsed: new Prisma.Decimal(si.quantityUsed),
              unitCost: new Prisma.Decimal(si.unitCost),
              lineCost: new Prisma.Decimal(si.lineCost),
            })),
          },
        },
      });
    }

    await applyPaymentEffectsInTx(tx, {
      rows: paymentRows,
      saleId,
      saleNumber: created.number,
      shiftId: shift.id,
      customerId,
      actorId,
    });

    return created;
  });

  await writeAuditLog({
    actorId,
    action: "pos.sale.create",
    entityType: "sale",
    entityId: sale.id,
    summary: `${isOrder ? "Pedido" : "Venta"} ${sale.number} por ${total}`,
    metadata: { total, items: lines.length, saleKind, paymentStatus },
    ipAddress: ip,
  });

  return sale;
}

export async function listSales(filters: {
  page?: number;
  limit?: number;
  status?: string;
  saleKind?: string;
  fulfillmentStatus?: string;
  paymentStatus?: string;
  cashShiftId?: string;
  q?: string;
}) {
  const q = filters.q?.trim();
  const statuses = filters.status
    ? filters.status
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const where = {
    cashShiftId: filters.cashShiftId || undefined,
    status:
      statuses.length === 0
        ? undefined
        : statuses.length === 1
          ? statuses[0]
          : { in: statuses },
    saleKind: filters.saleKind || undefined,
    fulfillmentStatus: filters.fulfillmentStatus || undefined,
    paymentStatus: filters.paymentStatus || undefined,
    OR: q
      ? [
          { number: { contains: q } },
          { customerName: { contains: q } },
          { phone: { contains: q } },
        ]
      : undefined,
  };
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(Math.max(1, filters.limit ?? 50), 200);
  const skip = (page - 1) * limit;

  const [total, rows] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.findMany({
      where,
      include: saleInclude,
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

/** Ventas/pedidos aún abiertos de un turno (bloquean el cierre de caja). */
export async function listOpenSalesForShift(cashShiftId: string) {
  return prisma.sale.findMany({
    where: {
      cashShiftId,
      status: "OPEN",
    },
    select: {
      id: true,
      number: true,
      saleKind: true,
      customerName: true,
      fulfillmentStatus: true,
      paymentStatus: true,
      total: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function getSale(id: string) {
  const sale = await prisma.sale.findUnique({
    where: { id },
    include: saleInclude,
  });
  if (!sale) throw new AppError(404, "SALE_NOT_FOUND", "Venta no encontrada");
  return sale;
}

export function serializeSales(
  sales: Awaited<ReturnType<typeof listSales>>["data"],
  includeSensitive: boolean,
) {
  return sales.map((s) => serializeSale(s, includeSensitive));
}

export function serializeOneSale(
  sale: Awaited<ReturnType<typeof getSale>>,
  includeSensitive: boolean,
) {
  return serializeSale(sale, includeSensitive);
}

type SaleWithRelations = Awaited<ReturnType<typeof getSale>>;

/** Revierte stock, caja y cuenta corriente de una venta/pedido (anulación o cancelación). */
async function reverseSaleInTx(
  tx: Prisma.TransactionClient,
  sale: SaleWithRelations,
  reason: string,
  actorId: string,
) {
  const outMovements = await tx.inventoryMovement.findMany({
    where: {
      referenceType: { in: ["sale", "order"] },
      referenceId: sale.id,
      quantityChange: { lt: 0 },
    },
  });
  for (const movement of outMovements) {
    await applyInventoryMovementInTx(tx, {
      productId: movement.productId,
      type: "RETURN_IN",
      quantityChange: Math.abs(toNumber(movement.quantityChange)),
      unitCost: toNumber(movement.unitCost),
      reason: `Anulación ${sale.number}: ${reason}`,
      referenceType: "sale_void",
      referenceId: sale.id,
      createdById: actorId,
    });
  }

  const hasCashRefund = sale.payments.some(
    (p) => p.status !== "VOIDED" && p.paymentMethod.isCash && p.status === "CONFIRMED",
  );
  let refundShiftId: string | null = sale.cashShiftId;
  if (hasCashRefund && sale.saleKind === "ORDER") {
    // Los cobros de pedidos pueden haber ocurrido en turnos posteriores: reintegrar en el turno abierto.
    const open = await tx.cashShift.findFirst({
      where: { status: "OPEN" },
      orderBy: { openedAt: "desc" },
    });
    refundShiftId = open?.id ?? sale.cashShiftId;
  } else if (hasCashRefund && !refundShiftId) {
    const open = await tx.cashShift.findFirst({
      where: { status: "OPEN" },
      orderBy: { openedAt: "desc" },
    });
    refundShiftId = open?.id ?? null;
  }

  for (const payment of sale.payments) {
    if (payment.status === "VOIDED") continue;
    if (payment.paymentMethod.isCash && payment.status === "CONFIRMED") {
      if (!refundShiftId) {
        throw new AppError(
          409,
          "NO_OPEN_SHIFT",
          "Abrí un turno de caja para reintegrar el efectivo cobrado",
        );
      }
      await tx.cashMovement.create({
        data: {
          id: randomUUID(),
          shiftId: refundShiftId,
          type: "SALE_VOID_OUT",
          amount: new Prisma.Decimal(-toNumber(payment.amount)),
          reason: `Anulación ${sale.number}`,
          referenceType: "sale_void",
          referenceId: sale.id,
          createdById: actorId,
        },
      });
    }
    if (payment.paymentMethod.code === "ACCOUNT" && sale.customerId) {
      await applyCustomerLedgerInTx(tx, {
        customerId: sale.customerId,
        type: "VOID_REVERSAL",
        amount: -toNumber(payment.amount),
        reason: `Anulación ${sale.number}: ${reason}`,
        referenceType: "sale_void",
        referenceId: sale.id,
        paymentMethod: "ACCOUNT",
        createdById: actorId,
      });
    }
  }
}

export async function voidSale(
  id: string,
  input: VoidPosSaleInput,
  actorId: string,
  ip?: string | null,
) {
  const { getOperationalLimits } = await import("../settings/settings.service.js");
  const limits = await getOperationalLimits();
  if (!limits.allowSaleVoid) {
    throw new AppError(
      403,
      "VOID_DISABLED",
      "La anulación de ventas está deshabilitada en Configuración",
    );
  }
  if (limits.requireVoidReason && (!input.reason || input.reason.trim().length < 3)) {
    throw new AppError(400, "VOID_REASON_REQUIRED", "Indicá el motivo de anulación");
  }

  const sale = await getSale(id);
  if (sale.status === "VOIDED") {
    throw new AppError(409, "ALREADY_VOIDED", "La venta ya está anulada");
  }

  const result = await prisma.$transaction(async (tx) => {
    await reverseSaleInTx(tx, sale, input.reason, actorId);

    return tx.sale.update({
      where: { id: sale.id },
      data: {
        status: "VOIDED",
        ...(sale.saleKind === "ORDER" ? { fulfillmentStatus: "CANCELLED" } : {}),
        voidedAt: new Date(),
        voidedById: actorId,
        voidReason: input.reason,
      },
      include: saleInclude,
    });
  });

  await writeAuditLog({
    actorId,
    action: "pos.sale.void",
    entityType: "sale",
    entityId: sale.id,
    summary: `Anulación ${sale.number}: ${input.reason}`,
    ipAddress: ip,
  });

  return result;
}

/** Registra un cobro (total o parcial) sobre una venta/pedido existente. */
export async function addSalePayment(
  saleId: string,
  input: AddSalePaymentInput,
  actorId: string,
  ip?: string | null,
) {
  const sale = await getSale(saleId);
  if (sale.status === "VOIDED") {
    throw new AppError(409, "SALE_VOIDED", "No se puede cobrar una venta anulada");
  }
  if (sale.status !== "OPEN" && sale.status !== "COMPLETED") {
    throw new AppError(409, "SALE_NOT_PAYABLE", "La venta no admite cobros");
  }
  if (sale.fulfillmentStatus === "CANCELLED") {
    throw new AppError(409, "SALE_CANCELLED", "No se puede cobrar un pedido cancelado");
  }

  const total = toNumber(sale.total);
  const alreadyAllocated = allocatedPaymentTotal(sale.payments);
  const remaining = roundMoney(total - alreadyAllocated);
  if (remaining <= 0.009) {
    throw new AppError(409, "ALREADY_PAID", "La venta ya está cobrada por completo");
  }
  if (input.amount - remaining > 0.009) {
    throw new AppError(
      400,
      "PAYMENT_EXCEEDS_TOTAL",
      `El pago (${roundMoney(input.amount)}) supera el saldo pendiente (${remaining})`,
    );
  }

  const methods = await listPaymentMethods();
  const methodByCode = new Map(methods.map((m) => [m.code, m]));
  const [row] = buildPaymentRows([input], methodByCode);
  if (!row) {
    throw new AppError(400, "PAYMENT_METHOD_INVALID", "Medio de pago inválido");
  }

  let shiftId: string | null = null;
  if (row.method.isCash) {
    const shift = await getOpenShift();
    if (!shift) {
      throw new AppError(409, "NO_OPEN_SHIFT", "Abrí un turno de caja para cobrar en efectivo");
    }
    shiftId = shift.id;
  }
  if (row.method.code === "ACCOUNT") {
    if (!sale.customerId) {
      throw new AppError(400, "CUSTOMER_REQUIRED", "La venta en cuenta corriente requiere un cliente");
    }
    await assertCustomerCanCharge(sale.customerId, row.amount);
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.salePayment.create({
      data: {
        id: randomUUID(),
        saleId: sale.id,
        paymentMethodId: row.paymentMethodId,
        amount: new Prisma.Decimal(row.amount),
        tenderedAmount:
          row.tenderedAmount != null ? new Prisma.Decimal(row.tenderedAmount) : null,
        changeAmount: row.changeAmount != null ? new Prisma.Decimal(row.changeAmount) : null,
        status: row.status,
        notes: row.notes,
      },
    });

    await applyPaymentEffectsInTx(tx, {
      rows: [row],
      saleId: sale.id,
      saleNumber: sale.number,
      shiftId,
      customerId: sale.customerId,
      actorId,
    });

    const payments = await tx.salePayment.findMany({ where: { saleId: sale.id } });
    const paymentStatus = derivePaymentStatus(total, confirmedPaidTotal(payments));
    const completes =
      paymentStatus === "PAID" &&
      sale.saleKind === "ORDER" &&
      sale.fulfillmentStatus === "DELIVERED";

    return tx.sale.update({
      where: { id: sale.id },
      data: {
        paymentStatus,
        ...(completes ? { status: "COMPLETED" } : {}),
      },
      include: saleInclude,
    });
  });

  await writeAuditLog({
    actorId,
    action: "pos.sale.payment",
    entityType: "sale",
    entityId: sale.id,
    summary: `Cobro ${row.amount} (${row.method.code}) en ${sale.number}`,
    metadata: { amount: row.amount, method: row.method.code, paymentStatus: updated.paymentStatus },
    ipAddress: ip,
  });

  return updated;
}

/** Anula un cobro puntual y revierte efectos de caja / cuenta corriente. */
export async function voidSalePayment(
  saleId: string,
  paymentId: string,
  input: VoidSalePaymentInput,
  actorId: string,
  ip?: string | null,
) {
  const reason = input.reason?.trim() || "Corrección de cobro";
  const sale = await getSale(saleId);
  if (sale.status === "VOIDED") {
    throw new AppError(409, "SALE_VOIDED", "No se puede corregir cobros de una venta anulada");
  }
  if (sale.fulfillmentStatus === "CANCELLED") {
    throw new AppError(409, "SALE_CANCELLED", "No se puede corregir cobros de un pedido cancelado");
  }

  const payment = sale.payments.find((p) => p.id === paymentId);
  if (!payment) {
    throw new AppError(404, "PAYMENT_NOT_FOUND", "Cobro no encontrado en esta venta");
  }
  if (payment.status === "VOIDED") {
    throw new AppError(409, "PAYMENT_ALREADY_VOIDED", "Ese cobro ya fue anulado");
  }

  const amount = toNumber(payment.amount);
  const needsCashOut = payment.paymentMethod.isCash && payment.status === "CONFIRMED";
  let refundShiftId: string | null = null;
  if (needsCashOut) {
    const open = await getOpenShift();
    refundShiftId = open?.id ?? sale.cashShiftId;
    if (!refundShiftId) {
      throw new AppError(
        409,
        "NO_OPEN_SHIFT",
        "Abrí un turno de caja para devolver el efectivo de este cobro",
      );
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.salePayment.update({
      where: { id: payment.id },
      data: {
        status: "VOIDED",
        notes: payment.notes
          ? `${payment.notes} · Anulado: ${reason}`
          : `Anulado: ${reason}`,
      },
    });

    if (needsCashOut && refundShiftId) {
      await tx.cashMovement.create({
        data: {
          id: randomUUID(),
          shiftId: refundShiftId,
          type: "SALE_VOID_OUT",
          amount: new Prisma.Decimal(-amount),
          reason: `Anulación cobro ${sale.number}: ${reason}`,
          referenceType: "sale_payment_void",
          referenceId: payment.id,
          createdById: actorId,
        },
      });
    }

    if (payment.paymentMethod.code === "ACCOUNT" && sale.customerId) {
      await applyCustomerLedgerInTx(tx, {
        customerId: sale.customerId,
        type: "VOID_REVERSAL",
        amount: -amount,
        reason: `Anulación cobro ${sale.number}: ${reason}`,
        referenceType: "sale_payment_void",
        referenceId: payment.id,
        paymentMethod: "ACCOUNT",
        createdById: actorId,
      });
    }

    const payments = await tx.salePayment.findMany({ where: { saleId: sale.id } });
    const total = toNumber(sale.total);
    const paymentStatus = derivePaymentStatus(total, confirmedPaidTotal(payments));
    const reopenCompletedOrder =
      sale.saleKind === "ORDER" &&
      sale.status === "COMPLETED" &&
      paymentStatus !== "PAID";
    const reopenCompletedCounter =
      sale.saleKind === "COUNTER" &&
      sale.status === "COMPLETED" &&
      paymentStatus !== "PAID";

    return tx.sale.update({
      where: { id: sale.id },
      data: {
        paymentStatus,
        ...(reopenCompletedOrder || reopenCompletedCounter ? { status: "OPEN" } : {}),
      },
      include: saleInclude,
    });
  });

  await writeAuditLog({
    actorId,
    action: "pos.sale.payment.void",
    entityType: "sale_payment",
    entityId: payment.id,
    summary: `Anulación cobro ${amount} (${payment.paymentMethod.code}) en ${sale.number}: ${reason}`,
    metadata: {
      saleId: sale.id,
      amount,
      method: payment.paymentMethod.code,
      paymentStatus: updated.paymentStatus,
      reason,
    },
    ipAddress: ip,
  });

  return updated;
}

/** Avanza el estado de entrega de un pedido (ORDER). CANCELLED revierte stock/caja y anula. */
export async function updateFulfillment(
  saleId: string,
  input: UpdateFulfillmentInput,
  actorId: string,
  ip?: string | null,
) {
  const sale = await getSale(saleId);
  if (sale.saleKind !== "ORDER" || !sale.fulfillmentStatus) {
    throw new AppError(400, "NOT_AN_ORDER", "Solo los pedidos tienen estado de entrega");
  }
  if (sale.status === "VOIDED") {
    throw new AppError(409, "SALE_VOIDED", "El pedido está anulado");
  }

  const current = sale.fulfillmentStatus as FulfillmentStatus;
  const next = input.status;
  const allowed = FULFILLMENT_STATUS_TRANSITIONS[current] ?? [];
  if (!allowed.includes(next)) {
    throw new AppError(
      400,
      "INVALID_TRANSITION",
      `No se puede pasar de ${current} a ${next}`,
    );
  }

  const note = input.note?.trim() || null;

  const updated = await prisma.$transaction(async (tx) => {
    if (next === "CANCELLED") {
      const reason = note ?? "Pedido cancelado";
      await reverseSaleInTx(tx, sale, reason, actorId);
      return tx.sale.update({
        where: { id: sale.id },
        data: {
          status: "VOIDED",
          fulfillmentStatus: "CANCELLED",
          voidedAt: new Date(),
          voidedById: actorId,
          voidReason: reason.slice(0, 255),
        },
        include: saleInclude,
      });
    }

    let inventoryCommittedAt = sale.inventoryCommittedAt;
    if (next === "DELIVERED" && !inventoryCommittedAt) {
      // Pedidos migrados sin stock descontado: se descuenta al entregar.
      for (const item of sale.items) {
        const qty = toNumber(item.quantity);
        if (item.itemType !== "PRODUCT" || qty <= 0) continue;
        await applyInventoryMovementInTx(tx, {
          productId: item.productId,
          type: "SALE_OUT",
          quantityChange: -qty,
          reason: `Pedido ${sale.number}`,
          referenceType: "sale",
          referenceId: sale.id,
          createdById: actorId,
        });
      }
      inventoryCommittedAt = new Date();
    }

    const completes = next === "DELIVERED" && sale.paymentStatus === "PAID";
    return tx.sale.update({
      where: { id: sale.id },
      data: {
        fulfillmentStatus: next,
        inventoryCommittedAt,
        ...(completes ? { status: "COMPLETED" } : {}),
      },
      include: saleInclude,
    });
  });

  await writeAuditLog({
    actorId,
    action: "pos.sale.fulfillment",
    entityType: "sale",
    entityId: sale.id,
    summary: `Pedido ${sale.number}: ${current} → ${next}${note ? ` (${note})` : ""}`,
    metadata: { from: current, to: next, note },
    ipAddress: ip,
  });

  return updated;
}

/** Edita datos de contacto/entrega de un pedido OPEN (no modifica ítems ni pagos). */
export async function updateSaleDetails(
  saleId: string,
  input: UpdateSaleDetailsInput,
  actorId: string,
  ip?: string | null,
) {
  const sale = await getSale(saleId);
  if (sale.saleKind !== "ORDER") {
    throw new AppError(400, "NOT_AN_ORDER", "Solo se pueden editar datos de pedidos");
  }
  if (sale.status === "VOIDED" || sale.fulfillmentStatus === "CANCELLED") {
    throw new AppError(409, "SALE_VOIDED", "No se puede editar un pedido anulado");
  }
  if (sale.status !== "OPEN") {
    throw new AppError(409, "SALE_LOCKED", "Solo se editan pedidos abiertos");
  }

  const nextChannel = input.channel ?? (sale.channel as "PICKUP" | "DELIVERY" | null);
  const nextAddress =
    input.address !== undefined ? input.address?.trim() || null : sale.address;
  const nextCustomerName =
    input.customerName !== undefined
      ? input.customerName?.trim() || null
      : sale.customerName;

  if (!nextCustomerName) {
    throw new AppError(400, "CUSTOMER_NAME_REQUIRED", "El pedido requiere nombre de cliente");
  }
  if (!nextChannel) {
    throw new AppError(400, "CHANNEL_REQUIRED", "El pedido requiere canal");
  }
  if (nextChannel === "DELIVERY" && !nextAddress) {
    throw new AppError(400, "ADDRESS_REQUIRED", "El pedido delivery requiere dirección");
  }

  const updated = await prisma.sale.update({
    where: { id: sale.id },
    data: {
      ...(input.channel !== undefined ? { channel: input.channel } : {}),
      ...(input.phone !== undefined ? { phone: input.phone?.trim() || null } : {}),
      ...(input.address !== undefined ? { address: nextAddress } : {}),
      ...(input.customerId !== undefined ? { customerId: input.customerId } : {}),
      ...(input.customerName !== undefined ? { customerName: nextCustomerName } : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
      ...(input.channel === "PICKUP" && input.address === undefined ? { address: null } : {}),
    },
    include: saleInclude,
  });

  await writeAuditLog({
    actorId,
    action: "pos.sale.update",
    entityType: "sale",
    entityId: sale.id,
    summary: `Pedido ${sale.number} actualizado`,
    metadata: { ...input },
    ipAddress: ip,
  });

  return updated;
}

export async function buildTicket(sale: Awaited<ReturnType<typeof getSale>>) {
  const { ensureSettingsDefaults, getOperationalLimits } = await import(
    "../settings/settings.service.js"
  );
  await ensureSettingsDefaults();
  const [profile, template, prefs, limits] = await Promise.all([
    prisma.businessProfile.findUnique({ where: { key: "default" } }),
    prisma.ticketTemplate.findUnique({ where: { code: "INTERNAL" } }),
    prisma.systemPreferences.findUnique({ where: { key: "default" } }),
    getOperationalLimits(),
  ]);

  const lines = sale.items.flatMap((i) => {
    const main = {
      name: i.productName,
      qty: toNumber(i.quantity),
      unit: i.unitLabel,
      unitPrice: toNumber(i.unitPrice),
      total: toNumber(i.lineTotal),
      detail: null as string | null,
    };
    const extras = (i.modifiers ?? []).map((m) => ({
      name: `  + ${m.ingredientName}`,
      qty: toNumber(m.quantity),
      unit: m.unitLabel,
      unitPrice: toNumber(m.unitPrice),
      total: toNumber(m.lineTotal),
      detail: "extra" as string | null,
    }));
    return [main, ...extras];
  });
  const payments = sale.payments
    .filter((p) => p.status !== "VOIDED")
    .map((p) => ({
      method: p.paymentMethod.name,
      amount: toNumber(p.amount),
      change: p.changeAmount != null ? toNumber(p.changeAmount) : null,
      status: p.status,
      notes: p.notes ?? null,
    }));

  const addressParts = [
    template?.showAddress !== false ? profile?.address : null,
    template?.showAddress !== false
      ? [profile?.city, profile?.province].filter(Boolean).join(", ") || null
      : null,
  ].filter(Boolean);

  return {
    businessName: profile?.tradeName ?? "Cabaña El Símbol & Vito",
    legalName: profile?.legalName ?? null,
    ticketType: "INTERNO",
    headerText: template?.headerText ?? profile?.tradeName ?? "Cabaña El Símbol & Vito",
    footerText: template?.footerText ?? "Gracias por su compra",
    customMessage:
      template?.customMessage ?? "Comprobante interno — no válido como factura",
    showBrandOnTicket: prefs?.showBrandOnTicket ?? true,
    showAddress: template?.showAddress ?? true,
    showPhone: template?.showPhone ?? true,
    showWhatsapp: template?.showWhatsapp ?? true,
    address: addressParts.join(" · ") || null,
    phone: template?.showPhone !== false ? profile?.phone ?? null : null,
    whatsapp: template?.showWhatsapp !== false ? profile?.whatsapp ?? null : null,
    paperWidthMm: template?.paperWidthMm ?? 80,
    copies: template?.copies ?? 1,
    allowTicketReprint: limits.allowTicketReprint,
    number: sale.number,
    createdAt: sale.createdAt,
    customerName: sale.customerName,
    customerPhone: sale.customer?.phone ?? null,
    status: sale.status,
    lines,
    subtotal: toNumber(sale.subtotal),
    discountAmount: toNumber(sale.discountAmount),
    surchargeAmount: toNumber(sale.surchargeAmount),
    total: toNumber(sale.total),
    payments,
    notes: sale.notes,
    footer:
      template?.customMessage ??
      "Comprobante interno — no válido como factura fiscal",
  };
}

export async function listPosCatalog(filters: {
  q?: string;
  brandId?: string;
  categoryId?: string;
  sandwichesOnly?: boolean;
}) {
  const products = await prisma.product.findMany({
    where: {
      isActive: true,
      brandId: filters.brandId,
      categoryId: filters.categoryId,
      ...(filters.sandwichesOnly
        ? { sandwichRecipe: { is: { isActive: true } } }
        : {
            OR: [
              { sandwichRecipe: { is: null } },
              { sandwichRecipe: { is: { isActive: true } } },
            ],
          }),
      ...(filters.q
        ? {
            AND: [
              {
                OR: [
                  { name: { contains: filters.q } },
                  { sku: { contains: filters.q } },
                  { barcode: { contains: filters.q } },
                ],
              },
            ],
          }
        : {}),
    },
    include: {
      brand: { select: { id: true, code: true, name: true } },
      category: { select: { id: true, name: true } },
      baseUnit: {
        select: { id: true, code: true, symbol: true, name: true, allowsDecimal: true },
      },
      inventoryBalance: true,
      sandwichRecipe: {
        select: {
          id: true,
          name: true,
          finalPrice: true,
          isActive: true,
          items: {
            select: {
              quantity: true,
              layerLabel: true,
              ingredient: {
                select: {
                  id: true,
                  name: true,
                  isActive: true,
                  salePrice: true,
                  baseUnit: {
                    select: { symbol: true, allowsDecimal: true },
                  },
                  inventoryBalance: { select: { quantity: true } },
                },
              },
            },
            orderBy: { sortOrder: "asc" },
          },
        },
      },
    },
    orderBy: { name: "asc" },
    take: 200,
  });

  return products.map((p) => {
    const opened = p.inventoryBalance ? toNumber(p.inventoryBalance.quantity) : 0;
    const intactUnits = p.inventoryBalance ? toNumber(p.inventoryBalance.intactUnits) : 0;
    const unitWeight = p.unitWeight != null ? toNumber(p.unitWeight) : null;
    const dualMode = p.dualMode;
    const totalKg =
      dualMode && unitWeight != null
        ? roundQty(intactUnits * unitWeight + opened)
        : opened;

    const recipe = p.sandwichRecipe?.isActive ? p.sandwichRecipe : null;

    let availablePortions: number | null = null;
    if (recipe?.items?.length) {
      let minPortions = Number.POSITIVE_INFINITY;
      for (const item of recipe.items) {
        if (!item.ingredient.isActive) {
          minPortions = 0;
          break;
        }
        const need = toNumber(item.quantity);
        if (need <= 0) continue;
        const have = item.ingredient.inventoryBalance
          ? toNumber(item.ingredient.inventoryBalance.quantity)
          : 0;
        minPortions = Math.min(minPortions, Math.floor(have / need));
      }
      availablePortions = Number.isFinite(minPortions) ? Math.max(0, minPortions) : 0;
    }

    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      salePrice: toNumber(p.salePrice),
      brand: p.brand,
      category: p.category,
      baseUnit: p.baseUnit,
      dualMode,
      unitWeight,
      unitSalePrice: p.unitSalePrice != null ? toNumber(p.unitSalePrice) : null,
      intactUnits,
      openedStock: opened,
      stock: recipe ? (availablePortions ?? 0) : totalKg,
      availablePortions,
      isSandwich: Boolean(recipe),
      sandwichRecipe: recipe
        ? {
            id: recipe.id,
            name: recipe.name,
            finalPrice: toNumber(recipe.finalPrice),
            isActive: recipe.isActive,
            ingredients: recipe.items
              .filter((it) => it.ingredient.isActive)
              .map((it) => ({
                ingredientId: it.ingredient.id,
                name: it.ingredient.name,
                quantity: toNumber(it.quantity),
                layerLabel: it.layerLabel,
                salePrice: toNumber(it.ingredient.salePrice),
                unitLabel: it.ingredient.baseUnit.symbol,
                allowsDecimal: it.ingredient.baseUnit.allowsDecimal,
                stock: it.ingredient.inventoryBalance
                  ? toNumber(it.ingredient.inventoryBalance.quantity)
                  : 0,
              })),
          }
        : null,
    };
  });
}
