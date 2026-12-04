import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const adminUser = `cust_admin_${Date.now()}`;
const password = "TestPass123!";
let adminId = "";
let brandId = "";
let unitId = "";
let productId = "";
let customerId = "";

beforeAll(async () => {
  const adminRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  const brand = await prisma.brand.findFirst({ where: { code: "SIMBOL" } });
  const unit = await prisma.unit.findFirst({ where: { code: "UNIT" } });
  if (!adminRole || !brand || !unit) throw new Error("Seeds incompletos");
  brandId = brand.id;
  unitId = unit.id;

  await prisma.cashShift.updateMany({
    where: { status: "OPEN" },
    data: {
      status: "CLOSED",
      closedAt: new Date(),
      closingNotes: "Cierre forzado por test de clientes",
    },
  });

  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUser,
      fullName: "Customers Admin",
      passwordHash: await hashPassword(password),
      roleId: adminRole.id,
      isActive: true,
    },
  });
  adminId = admin.id;

  const product = await prisma.product.create({
    data: {
      id: randomUUID(),
      brandId,
      baseUnitId: unitId,
      name: `Producto CC ${Date.now()}`,
      costPrice: 50,
      salePrice: 100,
      inventoryBalance: {
        create: { id: randomUUID(), quantity: 0, avgUnitCost: 50 },
      },
    },
  });
  productId = product.id;
});

afterAll(async () => {
  if (customerId) {
    await prisma.customerLedger.deleteMany({ where: { customerId } });
    await prisma.sale.updateMany({ where: { customerId }, data: { customerId: null } });
    await prisma.customer.delete({ where: { id: customerId } }).catch(() => undefined);
  }
  if (productId) {
    const sales = await prisma.saleItem.findMany({ where: { productId }, select: { saleId: true } });
    const saleIds = [...new Set(sales.map((s) => s.saleId))];
    for (const saleId of saleIds) {
      await prisma.salePayment.deleteMany({ where: { saleId } });
      await prisma.saleItem.deleteMany({ where: { saleId } });
      await prisma.cashMovement.deleteMany({ where: { referenceId: saleId } });
      await prisma.customerLedger.deleteMany({ where: { referenceId: saleId } });
      await prisma.inventoryMovement.deleteMany({ where: { referenceId: saleId } });
      await prisma.sale.delete({ where: { id: saleId } }).catch(() => undefined);
    }
    await prisma.inventoryLot.deleteMany({ where: { productId } });
    await prisma.inventoryMovement.deleteMany({ where: { productId } });
    await prisma.inventoryBalance.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } }).catch(() => undefined);
  }
  if (adminId) {
    const shifts = await prisma.cashShift.findMany({ where: { openedById: adminId } });
    for (const shift of shifts) {
      await prisma.cashCount.deleteMany({ where: { shiftId: shift.id } });
      await prisma.cashMovement.deleteMany({ where: { shiftId: shift.id } });
      await prisma.sale.deleteMany({ where: { cashShiftId: shift.id } }).catch(() => undefined);
      await prisma.cashShift.delete({ where: { id: shift.id } }).catch(() => undefined);
    }
    await prisma.session.deleteMany({ where: { userId: adminId } });
    await prisma.loginAttempt.deleteMany({ where: { username: adminUser } });
    await prisma.auditLog.deleteMany({ where: { actorId: adminId } });
    await prisma.user.delete({ where: { id: adminId } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function login() {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ username: adminUser, password });
  expect(res.status).toBe(200);
  return { agent, csrf: res.body.data.csrfToken as string };
}

describe("customers", () => {
  it("creates customer, charges on account via POS, and collects payment", async () => {
    const { agent, csrf } = await login();

    const created = await agent
      .post("/api/customers")
      .set("X-CSRF-Token", csrf)
      .send({
        name: "Cliente Fiado Test",
        phone: "3815550000",
        creditEnabled: true,
        creditLimit: 5000,
      });
    expect(created.status).toBe(201);
    customerId = created.body.data.id;
    expect(created.body.data.code).toMatch(/^C-\d{5}$/);
    expect(created.body.data.currentBalance).toBe(0);

    const listed = await agent.get("/api/customers?q=Cliente Fiado Test&page=1&limit=10");
    expect(listed.status).toBe(200);
    expect(listed.body.meta).toMatchObject({
      page: 1,
      limit: 10,
    });
    expect(listed.body.meta.total).toBeGreaterThanOrEqual(1);
    expect(listed.body.data.some((c: { id: string }) => c.id === customerId)).toBe(true);

    await agent
      .post("/api/inventory/entries")
      .set("X-CSRF-Token", csrf)
      .send({ productId, quantity: 10, unitCost: 50, reason: "Stock CC test" })
      .expect(201);

    await agent
      .post("/api/pos/shift/open")
      .set("X-CSRF-Token", csrf)
      .send({ openingFloat: 200 })
      .expect(201);

    const sale = await agent
      .post("/api/pos/sales")
      .set("X-CSRF-Token", csrf)
      .send({
        customerId,
        items: [{ productId, quantity: 2 }],
        payments: [{ paymentMethodCode: "ACCOUNT", amount: 200 }],
        idempotencyKey: `cc-sale-${Date.now()}`,
      });
    expect(sale.status).toBe(201);
    expect(sale.body.data.customerId).toBe(customerId);

    const detail = await agent.get(`/api/customers/${customerId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.currentBalance).toBe(200);
    expect(detail.body.data.ledger[0].type).toBe("SALE_CHARGE");

    // Fiado no debe sumar efectivo de caja
    const cash = await agent.get("/api/cash/shift");
    expect(cash.body.data.summary.expectedCash).toBe(200);

    const payment = await agent
      .post(`/api/customers/${customerId}/payments`)
      .set("X-CSRF-Token", csrf)
      .send({
        amount: 80,
        paymentMethodCode: "CASH",
        registerInCash: true,
        notes: "Pago parcial",
      });
    expect(payment.status).toBe(201);
    expect(payment.body.data.balanceAfter).toBe(120);

    const afterCash = await agent.get("/api/cash/shift");
    expect(afterCash.body.data.summary.expectedCash).toBe(280);

    const voided = await agent
      .post(`/api/pos/sales/${sale.body.data.id}/void`)
      .set("X-CSRF-Token", csrf)
      .send({ reason: "Anula fiado test" });
    expect(voided.status).toBe(200);

    const afterVoid = await agent.get(`/api/customers/${customerId}`);
    // 200 cargo - 80 pago - 200 reverso = -80? Wait: void reverses the SALE_CHARGE of 200,
    // so balance: 200 - 80 - 200 = -80 (credit). That's correct if they paid then we voided.
    expect(afterVoid.body.data.currentBalance).toBe(-80);
  });
});
