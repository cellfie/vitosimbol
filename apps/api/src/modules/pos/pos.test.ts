import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const adminUser = `pos_admin_${Date.now()}`;
const password = "TestPass123!";
let adminId = "";
let brandId = "";
let unitId = "";
let productId = "";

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
      closingNotes: "Cierre forzado por test de POS",
    },
  });

  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUser,
      fullName: "POS Admin",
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
      name: `Producto POS ${Date.now()}`,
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
  if (productId) {
    const sales = await prisma.saleItem.findMany({ where: { productId }, select: { saleId: true } });
    const saleIds = [...new Set(sales.map((s) => s.saleId))];
    for (const saleId of saleIds) {
      await prisma.salePayment.deleteMany({ where: { saleId } });
      await prisma.saleItem.deleteMany({ where: { saleId } });
      await prisma.cashMovement.deleteMany({ where: { referenceId: saleId } });
      await prisma.inventoryMovement.deleteMany({ where: { referenceId: saleId } });
      await prisma.sale.delete({ where: { id: saleId } }).catch(() => undefined);
    }
    await prisma.inventoryLot.deleteMany({ where: { productId } });
    await prisma.inventoryMovement.deleteMany({ where: { productId } });
    await prisma.inventoryBalance.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } }).catch(() => undefined);
  }
  if (adminId) {
    await prisma.cashMovement.deleteMany({ where: { createdById: adminId } });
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

describe("pos", () => {
  it("opens shift, sells with cash change, and voids restoring stock", async () => {
    const { agent, csrf } = await login();

    await agent
      .post("/api/inventory/entries")
      .set("X-CSRF-Token", csrf)
      .send({ productId, quantity: 10, unitCost: 100, reason: "Stock POS test" })
      .expect(201);

    const shift = await agent
      .post("/api/pos/shift/open")
      .set("X-CSRF-Token", csrf)
      .send({ openingFloat: 1000 });
    expect(shift.status).toBe(201);

    const sale = await agent
      .post("/api/pos/sales")
      .set("X-CSRF-Token", csrf)
      .send({
        items: [{ productId, quantity: 2 }],
        payments: [{ paymentMethodCode: "CASH", amount: 400, tenderedAmount: 500 }],
        idempotencyKey: `pos-test-${Date.now()}`,
      });
    expect(sale.status).toBe(201);
    expect(sale.body.data.total).toBe(400);
    expect(sale.body.data.number).toMatch(/^V-\d{4}-\d{6}$/);
    expect(sale.body.data.payments[0].changeAmount).toBe(100);

    const balance = await prisma.inventoryBalance.findUniqueOrThrow({ where: { productId } });
    expect(Number(balance.quantity)).toBe(8);

    const voided = await agent
      .post(`/api/pos/sales/${sale.body.data.id}/void`)
      .set("X-CSRF-Token", csrf)
      .send({ reason: "Prueba anulación" });
    expect(voided.status).toBe(200);
    expect(voided.body.data.status).toBe("VOIDED");

    const after = await prisma.inventoryBalance.findUniqueOrThrow({ where: { productId } });
    expect(Number(after.quantity)).toBe(10);
  });

  it("creates an ORDER sale, pays partially, advances fulfillment and cancels restoring stock", async () => {
    const { agent, csrf } = await login();
    const open = await prisma.cashShift.findFirst({ where: { status: "OPEN" } });
    if (!open) {
      await agent
        .post("/api/pos/shift/open")
        .set("X-CSRF-Token", csrf)
        .send({ openingFloat: 1000 })
        .expect(201);
    }
    const before = await prisma.inventoryBalance.findUniqueOrThrow({ where: { productId } });
    const startQty = Number(before.quantity);

    // ORDER sin customerName es rechazado
    await agent
      .post("/api/pos/sales")
      .set("X-CSRF-Token", csrf)
      .send({ saleKind: "ORDER", channel: "PICKUP", items: [{ productId, quantity: 1 }] })
      .expect(400);

    const created = await agent
      .post("/api/pos/sales")
      .set("X-CSRF-Token", csrf)
      .send({
        saleKind: "ORDER",
        channel: "PICKUP",
        customerName: "Cliente Pedido",
        items: [{ productId, quantity: 2 }],
        payments: [],
      });
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;
    expect(created.body.data.saleKind).toBe("ORDER");
    expect(created.body.data.status).toBe("OPEN");
    expect(created.body.data.fulfillmentStatus).toBe("PENDING");
    expect(created.body.data.paymentStatus).toBe("UNPAID");
    const afterCreate = await prisma.inventoryBalance.findUniqueOrThrow({ where: { productId } });
    expect(Number(afterCreate.quantity)).toBe(startQty - 2);

    const wrongPartial = await agent
      .post(`/api/pos/sales/${id}/payments`)
      .set("X-CSRF-Token", csrf)
      .send({ paymentMethodCode: "CASH", amount: 50 });
    expect(wrongPartial.status).toBe(201);
    expect(wrongPartial.body.data.paymentStatus).toBe("PARTIAL");
    const wrongPaymentId = wrongPartial.body.data.payments.find(
      (p: { status: string; amount: number }) => p.status === "CONFIRMED" && p.amount === 50,
    )?.id as string;
    expect(wrongPaymentId).toBeTruthy();

    const voidedWrong = await agent
      .post(`/api/pos/sales/${id}/payments/${wrongPaymentId}/void`)
      .set("X-CSRF-Token", csrf)
      .send({ reason: "Monto incorrecto" });
    expect(voidedWrong.status).toBe(200);
    expect(voidedWrong.body.data.paymentStatus).toBe("UNPAID");
    expect(voidedWrong.body.data.balanceDue).toBe(400);
    expect(
      voidedWrong.body.data.payments.some(
        (p: { id: string; status: string }) => p.id === wrongPaymentId && p.status === "VOIDED",
      ),
    ).toBe(true);

    const partial = await agent
      .post(`/api/pos/sales/${id}/payments`)
      .set("X-CSRF-Token", csrf)
      .send({ paymentMethodCode: "CASH", amount: 100 });
    expect(partial.status).toBe(201);
    expect(partial.body.data.paymentStatus).toBe("PARTIAL");

    await agent
      .post(`/api/pos/sales/${id}/payments`)
      .set("X-CSRF-Token", csrf)
      .send({ paymentMethodCode: "CASH", amount: 999 })
      .expect(400);

    const rest = await agent
      .post(`/api/pos/sales/${id}/payments`)
      .set("X-CSRF-Token", csrf)
      .send({ paymentMethodCode: "CASH", amount: 300 });
    expect(rest.body.data.paymentStatus).toBe("PAID");
    expect(rest.body.data.status).toBe("OPEN");

    await agent
      .patch(`/api/pos/sales/${id}/fulfillment`)
      .set("X-CSRF-Token", csrf)
      .send({ status: "READY" })
      .expect(400);

    for (const status of ["PREPARING", "READY", "DELIVERED"]) {
      const res = await agent
        .patch(`/api/pos/sales/${id}/fulfillment`)
        .set("X-CSRF-Token", csrf)
        .send({ status });
      expect(res.status).toBe(200);
    }
    const delivered = await agent.get(`/api/pos/sales/${id}`);
    expect(delivered.body.data.status).toBe("COMPLETED");
    expect(delivered.body.data.fulfillmentStatus).toBe("DELIVERED");

    const list = await agent.get("/api/pos/sales?saleKind=ORDER&paymentStatus=PAID&q=Cliente%20Pedido");
    expect(list.status).toBe(200);
    expect(list.body.data.some((s: { id: string }) => s.id === id)).toBe(true);

    const history = await agent.get("/api/pos/sales?status=COMPLETED,VOIDED");
    expect(history.status).toBe(200);
    expect(history.body.data.every((s: { status: string }) => s.status !== "OPEN")).toBe(true);
    expect(history.body.data.some((s: { id: string }) => s.id === id)).toBe(true);

    // Segundo pedido: editar datos, luego cancelar y devolver stock
    const second = await agent
      .post("/api/pos/sales")
      .set("X-CSRF-Token", csrf)
      .send({
        saleKind: "ORDER",
        channel: "DELIVERY",
        customerName: "Cliente Delivery",
        address: "Calle 123",
        items: [{ productId, quantity: 1 }],
      });
    expect(second.status).toBe(201);

    const edited = await agent
      .patch(`/api/pos/sales/${second.body.data.id}`)
      .set("X-CSRF-Token", csrf)
      .send({
        customerName: "Cliente Editado",
        phone: "3815550000",
        channel: "PICKUP",
        notes: "Retira a las 18",
      });
    expect(edited.status).toBe(200);
    expect(edited.body.data.customerName).toBe("Cliente Editado");
    expect(edited.body.data.channel).toBe("PICKUP");
    expect(edited.body.data.phone).toBe("3815550000");

    const cancelled = await agent
      .patch(`/api/pos/sales/${second.body.data.id}/fulfillment`)
      .set("X-CSRF-Token", csrf)
      .send({ status: "CANCELLED", note: "Cliente desistió" });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe("VOIDED");
    const final = await prisma.inventoryBalance.findUniqueOrThrow({ where: { productId } });
    expect(Number(final.quantity)).toBe(startQty - 2);
  });
});
