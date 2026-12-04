import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const adminUser = `cash_admin_${Date.now()}`;
const password = "TestPass123!";
let adminId = "";

beforeAll(async () => {
  const adminRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  if (!adminRole) throw new Error("Seeds incompletos");

  // Liberar turno abierto de otras suites (DB compartida).
  await prisma.cashShift.updateMany({
    where: { status: "OPEN" },
    data: {
      status: "CLOSED",
      closedAt: new Date(),
      closingNotes: "Cierre forzado por test de caja",
    },
  });

  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUser,
      fullName: "Cash Admin",
      passwordHash: await hashPassword(password),
      roleId: adminRole.id,
      isActive: true,
    },
  });
  adminId = admin.id;
});

afterAll(async () => {
  if (adminId) {
    const shifts = await prisma.cashShift.findMany({
      where: { OR: [{ openedById: adminId }, { closedById: adminId }] },
    });
    for (const shift of shifts) {
      await prisma.cashCount.deleteMany({ where: { shiftId: shift.id } });
      await prisma.cashMovement.deleteMany({ where: { shiftId: shift.id } });
      await prisma.sale.deleteMany({ where: { cashShiftId: shift.id } }).catch(() => undefined);
      await prisma.cashShift.delete({ where: { id: shift.id } }).catch(() => undefined);
    }
    await prisma.cashMovement.deleteMany({ where: { createdById: adminId } });
    await prisma.cashCount.deleteMany({ where: { createdById: adminId } });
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

describe("cash", () => {
  it("opens shift, records movements, interim count, and closes", async () => {
    const { agent, csrf } = await login();

    // Cerrar cualquier turno abierto de pruebas previas (p.ej. POS)
    const current = await agent.get("/api/cash/shift");
    if (current.body.data) {
      await agent
        .post("/api/cash/shift/close")
        .set("X-CSRF-Token", csrf)
        .send({
          countedCash: current.body.data.summary.expectedCash,
          countedDigital: current.body.data.summary.expectedDigital ?? 0,
          notes: "Cierre previo test",
        });
    }

    const open = await agent
      .post("/api/cash/shift/open")
      .set("X-CSRF-Token", csrf)
      .send({ openingFloat: 500, notes: "Apertura test caja" });
    expect(open.status).toBe(201);
    expect(open.body.data.status).toBe("OPEN");
    expect(open.body.data.openingFloat).toBe(500);
    expect(open.body.data.summary.expectedCash).toBe(500);

    const dup = await agent
      .post("/api/cash/shift/open")
      .set("X-CSRF-Token", csrf)
      .send({ openingFloat: 100 });
    expect(dup.status).toBe(409);

    const income = await agent
      .post("/api/cash/movements")
      .set("X-CSRF-Token", csrf)
      .send({ type: "CASH_IN", amount: 200, reason: "Ingreso varios" });
    expect(income.status).toBe(201);
    expect(income.body.data.amount).toBe(200);

    const out = await agent
      .post("/api/cash/movements")
      .set("X-CSRF-Token", csrf)
      .send({ type: "CASH_OUT", amount: 50, reason: "Compra insumos menores" });
    expect(out.status).toBe(201);
    expect(out.body.data.amount).toBe(-50);

    const withdrawal = await agent
      .post("/api/cash/movements")
      .set("X-CSRF-Token", csrf)
      .send({ type: "WITHDRAWAL", amount: 100, reason: "Retiro a dueño" });
    expect(withdrawal.status).toBe(201);
    expect(withdrawal.body.data.amount).toBe(-100);

    const shift = await agent.get("/api/cash/shift");
    expect(shift.status).toBe(200);
    // 500 + 200 - 50 - 100 = 550
    expect(shift.body.data.summary.expectedCash).toBe(550);

    const count = await agent
      .post("/api/cash/count")
      .set("X-CSRF-Token", csrf)
      .send({ countedCash: 540, notes: "Arqueo intermedio" });
    expect(count.status).toBe(201);
    expect(count.body.data.kind).toBe("INTERIM");
    expect(count.body.data.expectedCash).toBe(550);
    expect(count.body.data.countedCash).toBe(540);
    expect(count.body.data.difference).toBe(-10);

    const closed = await agent
      .post("/api/cash/shift/close")
      .set("X-CSRF-Token", csrf)
      .send({ countedCash: 555, countedDigital: 0, notes: "Cierre con sobrante" });
    expect(closed.status).toBe(200);
    expect(closed.body.data.status).toBe("CLOSED");
    expect(closed.body.data.expectedCash).toBe(550);
    expect(closed.body.data.countedCash).toBe(555);
    expect(closed.body.data.difference).toBe(5);
    expect(closed.body.data.expectedDigital).toBe(0);
    expect(closed.body.data.countedDigital).toBe(0);
    expect(closed.body.data.digitalDifference).toBe(0);
    expect(closed.body.data.counts.some((c: { kind: string }) => c.kind === "CLOSING")).toBe(true);

    const after = await agent.get("/api/cash/shift");
    expect(after.body.data).toBeNull();

    const history = await agent.get("/api/cash/shifts?status=CLOSED&limit=5");
    expect(history.status).toBe(200);
    expect(history.body.data.length).toBeGreaterThan(0);
    expect(history.body.data[0].status).toBe("CLOSED");
  });

  it("blocks closing while the shift has open orders", async () => {
    const { agent, csrf } = await login();

    const current = await agent.get("/api/cash/shift");
    if (current.body.data) {
      await agent
        .post("/api/cash/shift/close")
        .set("X-CSRF-Token", csrf)
        .send({
          countedCash: current.body.data.summary.expectedCash,
          countedDigital: current.body.data.summary.expectedDigital ?? 0,
          notes: "Cierre previo test pedidos",
        });
    }

    const brand = await prisma.brand.findFirst({ where: { code: "SIMBOL" } });
    const unit = await prisma.unit.findFirst({ where: { code: "UNIT" } });
    if (!brand || !unit) throw new Error("Seeds incompletos");

    const product = await prisma.product.create({
      data: {
        id: randomUUID(),
        brandId: brand.id,
        baseUnitId: unit.id,
        name: `Producto caja pedidos ${Date.now()}`,
        costPrice: 50,
        salePrice: 100,
        inventoryBalance: {
          create: { id: randomUUID(), quantity: 20, avgUnitCost: 50 },
        },
      },
    });

    try {
      const open = await agent
        .post("/api/cash/shift/open")
        .set("X-CSRF-Token", csrf)
        .send({ openingFloat: 300, notes: "Turno con pedido abierto" });
      expect(open.status).toBe(201);
      const shiftId = open.body.data.id as string;

      const order = await agent
        .post("/api/pos/sales")
        .set("X-CSRF-Token", csrf)
        .send({
          saleKind: "ORDER",
          channel: "PICKUP",
          customerName: "Pedido Bloquea Cierre",
          items: [{ productId: product.id, quantity: 1 }],
          payments: [],
        });
      expect(order.status).toBe(201);
      expect(order.body.data.status).toBe("OPEN");

      const blocked = await agent
        .post("/api/cash/shift/close")
        .set("X-CSRF-Token", csrf)
        .send({ countedCash: 300, countedDigital: 0, notes: "Intento con pedido abierto" });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.code).toBe("OPEN_ORDERS_PENDING");
      expect(blocked.body.error.details.count).toBeGreaterThanOrEqual(1);

      const shiftView = await agent.get("/api/cash/shift");
      expect(shiftView.body.data.summary.openOrdersCount).toBeGreaterThanOrEqual(1);
      expect(shiftView.body.data.openOrders.length).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(shiftView.body.data.salesByBrand)).toBe(true);
      expect(shiftView.body.data.salesByBrand.length).toBeGreaterThanOrEqual(1);
      expect(shiftView.body.data.salesByBrand[0].amount).toBe(100);
      expect(Array.isArray(shiftView.body.data.paymentsByMethod)).toBe(true);

      const sameShiftOrders = await agent.get(
        `/api/pos/sales?saleKind=ORDER&status=OPEN&cashShiftId=${shiftId}`,
      );
      expect(sameShiftOrders.status).toBe(200);
      expect(
        sameShiftOrders.body.data.some((s: { id: string }) => s.id === order.body.data.id),
      ).toBe(true);

      await agent
        .patch(`/api/pos/sales/${order.body.data.id}/fulfillment`)
        .set("X-CSRF-Token", csrf)
        .send({ status: "CANCELLED", note: "Cancelado para cerrar caja" })
        .expect(200);

      const closed = await agent
        .post("/api/cash/shift/close")
        .set("X-CSRF-Token", csrf)
        .send({ countedCash: 300, countedDigital: 0, notes: "Cierre tras cancelar pedido" });
      expect(closed.status).toBe(200);
      expect(closed.body.data.status).toBe("CLOSED");
      expect(closed.body.data.countedDigital).toBe(0);

      const otherShiftOrders = await agent.get(
        `/api/pos/sales?saleKind=ORDER&status=OPEN&cashShiftId=${shiftId}`,
      );
      expect(otherShiftOrders.body.data).toHaveLength(0);
    } finally {
      const sales = await prisma.saleItem.findMany({
        where: { productId: product.id },
        select: { saleId: true },
      });
      const saleIds = [...new Set(sales.map((s) => s.saleId))];
      for (const saleId of saleIds) {
        await prisma.salePayment.deleteMany({ where: { saleId } });
        await prisma.saleItem.deleteMany({ where: { saleId } });
        await prisma.inventoryMovement.deleteMany({ where: { referenceId: saleId } });
        await prisma.cashMovement.deleteMany({ where: { referenceId: saleId } });
        await prisma.sale.delete({ where: { id: saleId } }).catch(() => undefined);
      }
      await prisma.inventoryLot.deleteMany({ where: { productId: product.id } });
      await prisma.inventoryMovement.deleteMany({ where: { productId: product.id } });
      await prisma.inventoryBalance.deleteMany({ where: { productId: product.id } });
      await prisma.product.delete({ where: { id: product.id } }).catch(() => undefined);
    }
  });
});
