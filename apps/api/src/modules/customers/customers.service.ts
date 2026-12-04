import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type {
  CreateCustomerInput,
  CustomerAdjustmentInput,
  CustomerPaymentInput,
  UpdateCustomerInput,
} from "@cabana/shared";
import { roundMoney } from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";
import { getOpenShift } from "../cash/cash.service.js";

function emptyToNull(value?: string | null) {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

async function nextCustomerCode(tx: Prisma.TransactionClient) {
  const last = await tx.customer.findFirst({
    orderBy: { createdAt: "desc" },
    select: { code: true },
  });
  let next = 1;
  if (last?.code) {
    const match = /^C-(\d+)$/.exec(last.code);
    if (match) next = Number(match[1]) + 1;
  }
  return `C-${String(next).padStart(5, "0")}`;
}

export function serializeCustomer(row: {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  document: string | null;
  notes: string | null;
  creditEnabled: boolean;
  creditLimit: Prisma.Decimal | null;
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
    creditEnabled: row.creditEnabled,
    creditLimit: row.creditLimit != null ? toNumber(row.creditLimit) : null,
    currentBalance: toNumber(row.currentBalance),
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listCustomers(filters: {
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

  const where: Prisma.CustomerWhereInput = {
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
    prisma.customer.count({ where }),
    prisma.customer.findMany({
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

export async function getCustomer(id: string) {
  const customer = await prisma.customer.findUnique({ where: { id } });
  if (!customer) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Cliente no encontrado");
  return customer;
}

export async function getCustomerDetail(id: string) {
  const customer = await getCustomer(id);
  const ledger = await prisma.customerLedger.findMany({
    where: { customerId: id },
    orderBy: { createdAt: "desc" },
    take: 80,
  });
  const sales = await prisma.sale.findMany({
    where: { customerId: id },
    orderBy: { createdAt: "desc" },
    take: 40,
    select: {
      id: true,
      number: true,
      total: true,
      status: true,
      createdAt: true,
      customerName: true,
    },
  });
  return { customer, ledger, sales };
}

export async function createCustomer(input: CreateCustomerInput, actorId: string, ip?: string | null) {
  const customer = await prisma.$transaction(async (tx) => {
    const code = await nextCustomerCode(tx);
    return tx.customer.create({
      data: {
        id: randomUUID(),
        code,
        name: input.name.trim(),
        phone: emptyToNull(input.phone),
        email: emptyToNull(input.email),
        document: emptyToNull(input.document),
        notes: emptyToNull(input.notes),
        creditEnabled: input.creditEnabled ?? true,
        creditLimit:
          input.creditLimit != null ? new Prisma.Decimal(roundMoney(input.creditLimit)) : null,
        isActive: input.isActive ?? true,
      },
    });
  });

  await writeAuditLog({
    actorId,
    action: "customers.create",
    entityType: "customer",
    entityId: customer.id,
    summary: `Alta cliente ${customer.code} ${customer.name}`,
    ipAddress: ip,
  });

  return customer;
}

export async function updateCustomer(
  id: string,
  input: UpdateCustomerInput,
  actorId: string,
  ip?: string | null,
) {
  await getCustomer(id);
  const customer = await prisma.customer.update({
    where: { id },
    data: {
      name: input.name?.trim(),
      phone: input.phone !== undefined ? emptyToNull(input.phone) : undefined,
      email: input.email !== undefined ? emptyToNull(input.email) : undefined,
      document: input.document !== undefined ? emptyToNull(input.document) : undefined,
      notes: input.notes !== undefined ? emptyToNull(input.notes) : undefined,
      creditEnabled: input.creditEnabled,
      creditLimit:
        input.creditLimit === undefined
          ? undefined
          : input.creditLimit == null
            ? null
            : new Prisma.Decimal(roundMoney(input.creditLimit)),
      isActive: input.isActive,
    },
  });

  await writeAuditLog({
    actorId,
    action: "customers.update",
    entityType: "customer",
    entityId: customer.id,
    summary: `Actualización cliente ${customer.code}`,
    ipAddress: ip,
  });

  return customer;
}

type LedgerTx = Prisma.TransactionClient;

/** Aplica movimiento de CC y actualiza saldo en la misma TX. */
export async function applyCustomerLedgerInTx(
  tx: LedgerTx,
  input: {
    customerId: string;
    type: "SALE_CHARGE" | "PAYMENT" | "ADJUSTMENT" | "VOID_REVERSAL";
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

  await tx.$queryRaw`SELECT id FROM customers WHERE id = ${input.customerId} FOR UPDATE`;
  const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
  if (!customer || !customer.isActive) {
    throw new AppError(404, "CUSTOMER_NOT_FOUND", "Cliente no encontrado o inactivo");
  }

  const balanceAfter = roundMoney(toNumber(customer.currentBalance) + amount);

  const entry = await tx.customerLedger.create({
    data: {
      id: randomUUID(),
      customerId: customer.id,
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

  await tx.customer.update({
    where: { id: customer.id },
    data: { currentBalance: new Prisma.Decimal(balanceAfter) },
  });

  return { entry, balanceAfter, customer };
}

export async function assertCustomerCanCharge(
  customerId: string,
  chargeAmount: number,
) {
  const customer = await getCustomer(customerId);
  if (!customer.isActive) {
    throw new AppError(409, "CUSTOMER_INACTIVE", "El cliente está inactivo");
  }
  if (!customer.creditEnabled) {
    throw new AppError(409, "CREDIT_DISABLED", "El cliente no tiene cuenta corriente habilitada");
  }
  if (customer.creditLimit != null) {
    const next = roundMoney(toNumber(customer.currentBalance) + chargeAmount);
    if (next - toNumber(customer.creditLimit) > 0.009) {
      throw new AppError(
        409,
        "CREDIT_LIMIT",
        `Supera el límite de crédito (${toNumber(customer.creditLimit)})`,
      );
    }
  }
  return customer;
}

export async function registerCustomerPayment(
  customerId: string,
  input: CustomerPaymentInput,
  actorId: string,
  ip?: string | null,
) {
  const amount = roundMoney(input.amount);
  const customer = await getCustomer(customerId);
  if (toNumber(customer.currentBalance) <= 0) {
    throw new AppError(409, "NO_BALANCE", "El cliente no tiene saldo pendiente");
  }
  if (amount - toNumber(customer.currentBalance) > 0.009) {
    throw new AppError(400, "PAYMENT_TOO_HIGH", "El pago supera el saldo deudor");
  }

  const methods = await prisma.paymentMethod.findMany({ where: { isActive: true } });
  const method = methods.find((m) => m.code === input.paymentMethodCode);
  if (!method || method.code === "ACCOUNT") {
    throw new AppError(400, "PAYMENT_METHOD_INVALID", "Medio de cobranza inválido");
  }

  const registerInCash = Boolean(input.registerInCash && method.isCash);
  if (registerInCash) {
    const shift = await getOpenShift();
    if (!shift) {
      throw new AppError(409, "NO_OPEN_SHIFT", "No hay turno de caja abierto para registrar el efectivo");
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const applied = await applyCustomerLedgerInTx(tx, {
      customerId,
      type: "PAYMENT",
      amount: -amount,
      reason: input.notes?.trim() || `Cobranza ${method.name}`,
      referenceType: "customer_payment",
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
          type: "CASH_IN",
          amount: new Prisma.Decimal(amount),
          reason: `Cobranza CC ${customer.code}: ${customer.name}`,
          referenceType: "customer_ledger",
          referenceId: applied.entry.id,
          createdById: actorId,
        },
      });
    }

    return applied;
  });

  await writeAuditLog({
    actorId,
    action: "customers.payment",
    entityType: "customer",
    entityId: customerId,
    summary: `Cobranza ${amount} a ${customer.code} vía ${method.code}`,
    metadata: { amount, method: method.code, balanceAfter: result.balanceAfter },
    ipAddress: ip,
  });

  return result;
}

export async function adjustCustomerBalance(
  customerId: string,
  input: CustomerAdjustmentInput,
  actorId: string,
  ip?: string | null,
) {
  const amount = roundMoney(input.amount);
  const result = await prisma.$transaction(async (tx) => {
    return applyCustomerLedgerInTx(tx, {
      customerId,
      type: "ADJUSTMENT",
      amount,
      reason: input.reason,
      referenceType: "customer_adjustment",
      createdById: actorId,
    });
  });

  await writeAuditLog({
    actorId,
    action: "customers.adjustment",
    entityType: "customer",
    entityId: customerId,
    summary: `Ajuste CC ${amount}: ${input.reason}`,
    metadata: { amount, balanceAfter: result.balanceAfter },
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
