import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const adminUser = `purch_admin_${Date.now()}`;
const password = "TestPass123!";
let adminId = "";
let brandId = "";
let unitId = "";
let productId = "";
let supplierId = "";
let purchaseId = "";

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
      closingNotes: "Cierre forzado por test de compras",
    },
  });

  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUser,
      fullName: "Purchases Admin",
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
      name: `Insumo compra ${Date.now()}`,
      costPrice: 100,
      salePrice: 200,
      inventoryBalance: {
        create: { id: randomUUID(), quantity: 0, avgUnitCost: 100 },
      },
    },
  });
  productId = product.id;
});

afterAll(async () => {
  if (purchaseId) {
    await prisma.supplierLedger.deleteMany({ where: { referenceId: purchaseId } });
    await prisma.inventoryMovement.deleteMany({ where: { referenceId: purchaseId } });
    await prisma.purchaseItem.deleteMany({ where: { purchaseId } });
    await prisma.purchase.delete({ where: { id: purchaseId } }).catch(() => undefined);
  }
  if (supplierId) {
    await prisma.supplierLedger.deleteMany({ where: { supplierId } });
    await prisma.purchase.deleteMany({ where: { supplierId } }).catch(() => undefined);
    await prisma.supplier.delete({ where: { id: supplierId } }).catch(() => undefined);
  }
  if (productId) {
    await prisma.productPriceHistory.deleteMany({ where: { productId } });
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

describe("purchases", () => {
  it("creates supplier, receives purchase into stock, pays and voids", async () => {
    const { agent, csrf } = await login();

    const supplier = await agent
      .post("/api/suppliers")
      .set("X-CSRF-Token", csrf)
      .send({ name: "Distribuidora Norte", phone: "3811112222" });
    expect(supplier.status).toBe(201);
    supplierId = supplier.body.data.id;
    expect(supplier.body.data.code).toMatch(/^P-\d{5}$/);

    const purchase = await agent
      .post("/api/purchases")
      .set("X-CSRF-Token", csrf)
      .send({
        supplierId,
        receiveNow: true,
        notes: "Compra test etapa 9",
        items: [{ productId, quantity: 10, unitCost: 120 }],
      });
    expect(purchase.status).toBe(201);
    purchaseId = purchase.body.data.id;
    expect(purchase.body.data.status).toBe("RECEIVED");
    expect(purchase.body.data.number).toMatch(/^COM-\d{4}-\d{6}$/);
    expect(purchase.body.data.total).toBe(1200);

    const listed = await agent.get(
      `/api/purchases?page=1&limit=10&supplierId=${supplierId}`,
    );
    expect(listed.status).toBe(200);
    expect(listed.body.meta).toMatchObject({ page: 1, limit: 10 });
    expect(listed.body.data.some((p: { id: string }) => p.id === purchaseId)).toBe(
      true,
    );

    const balance = await prisma.inventoryBalance.findUniqueOrThrow({ where: { productId } });
    expect(Number(balance.quantity)).toBe(10);
    expect(Number(balance.avgUnitCost)).toBe(120);

    const product = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    expect(Number(product.costPrice)).toBe(120);

    const detail = await agent.get(`/api/suppliers/${supplierId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.currentBalance).toBe(1200);

    await agent
      .post("/api/cash/shift/open")
      .set("X-CSRF-Token", csrf)
      .send({ openingFloat: 2000 })
      .expect(201);

    const pay = await agent
      .post(`/api/suppliers/${supplierId}/payments`)
      .set("X-CSRF-Token", csrf)
      .send({
        amount: 400,
        paymentMethodCode: "CASH",
        registerInCash: true,
        notes: "Pago parcial",
      });
    expect(pay.status).toBe(201);
    expect(pay.body.data.balanceAfter).toBe(800);

    const cash = await agent.get("/api/cash/shift");
    expect(cash.body.data.summary.expectedCash).toBe(1600);

    const voided = await agent
      .post(`/api/purchases/${purchaseId}/void`)
      .set("X-CSRF-Token", csrf)
      .send({ reason: "Anulación test compra" });
    expect(voided.status).toBe(200);
    expect(voided.body.data.status).toBe("VOIDED");

    const afterStock = await prisma.inventoryBalance.findUniqueOrThrow({ where: { productId } });
    expect(Number(afterStock.quantity)).toBe(0);

    const afterSupplier = await agent.get(`/api/suppliers/${supplierId}`);
    // 1200 cargo - 400 pago - 1200 reverso = -400 (a favor)
    expect(afterSupplier.body.data.currentBalance).toBe(-400);
  });
});
