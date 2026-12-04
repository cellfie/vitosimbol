import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const adminUser = `rep_admin_${Date.now()}`;
const empUser = `rep_emp_${Date.now()}`;
const password = "TestPass123!";
let adminId = "";
let empId = "";
let brandId = "";
let unitId = "";
let productId = "";

function today() {
  return new Date().toISOString().slice(0, 10);
}

beforeAll(async () => {
  const adminRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  const empRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.EMPLOYEE } });
  const brand = await prisma.brand.findFirst({ where: { code: "SIMBOL" } });
  const unit = await prisma.unit.findFirst({ where: { code: "UNIT" } });
  if (!adminRole || !empRole || !brand || !unit) throw new Error("Seeds incompletos");
  brandId = brand.id;
  unitId = unit.id;

  await prisma.cashShift.updateMany({
    where: { status: "OPEN" },
    data: {
      status: "CLOSED",
      closedAt: new Date(),
      closingNotes: "Cierre forzado por test de reportes",
    },
  });

  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUser,
      fullName: "Reports Admin",
      passwordHash: await hashPassword(password),
      roleId: adminRole.id,
      isActive: true,
    },
  });
  adminId = admin.id;

  const emp = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: empUser,
      fullName: "Reports Employee",
      passwordHash: await hashPassword(password),
      roleId: empRole.id,
      isActive: true,
    },
  });
  empId = emp.id;

  const product = await prisma.product.create({
    data: {
      id: randomUUID(),
      brandId,
      baseUnitId: unitId,
      name: `Prod reporte ${Date.now()}`,
      costPrice: 40,
      salePrice: 100,
      minStock: 1000,
      inventoryBalance: {
        create: { id: randomUUID(), quantity: 5, avgUnitCost: 40 },
      },
    },
  });
  productId = product.id;
});

afterAll(async () => {
  if (productId) {
    await prisma.productPriceHistory.deleteMany({ where: { productId } });
    await prisma.inventoryLot.deleteMany({ where: { productId } });
    await prisma.inventoryMovement.deleteMany({ where: { productId } });
    await prisma.inventoryBalance.deleteMany({ where: { productId } });
    await prisma.saleItem.deleteMany({ where: { productId } }).catch(() => undefined);
    await prisma.product.delete({ where: { id: productId } }).catch(() => undefined);
  }
  for (const [id, username] of [
    [adminId, adminUser],
    [empId, empUser],
  ] as const) {
    if (!id) continue;
    const shifts = await prisma.cashShift.findMany({ where: { openedById: id } });
    for (const shift of shifts) {
      const sales = await prisma.sale.findMany({ where: { cashShiftId: shift.id } });
      for (const sale of sales) {
        await prisma.salePayment.deleteMany({ where: { saleId: sale.id } });
        await prisma.saleItem.deleteMany({ where: { saleId: sale.id } });
        await prisma.sale.delete({ where: { id: sale.id } }).catch(() => undefined);
      }
      await prisma.cashCount.deleteMany({ where: { shiftId: shift.id } });
      await prisma.cashMovement.deleteMany({ where: { shiftId: shift.id } });
      await prisma.cashShift.delete({ where: { id: shift.id } }).catch(() => undefined);
    }
    await prisma.session.deleteMany({ where: { userId: id } });
    await prisma.loginAttempt.deleteMany({ where: { username } });
    await prisma.auditLog.deleteMany({ where: { actorId: id } });
    await prisma.user.delete({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function login(username: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ username, password });
  expect(res.status).toBe(200);
  return { agent, csrf: res.body.data.csrfToken as string };
}

describe("reports", () => {
  it("returns dashboard with sales and low stock; profit only for sensitive", async () => {
    const { agent, csrf } = await login(adminUser);

    const open = await agent
      .post("/api/cash/shift/open")
      .set("x-csrf-token", csrf)
      .send({ openingFloat: 500 });
    expect(open.status).toBe(201);

    const sale = await agent
      .post("/api/pos/sales")
      .set("x-csrf-token", csrf)
      .send({
        items: [{ productId, quantity: 2 }],
        payments: [{ paymentMethodCode: "CASH", amount: 200, tenderedAmount: 200 }],
        idempotencyKey: `rep-sale-${Date.now()}`,
      });
    expect(sale.status).toBe(201);

    const day = today();
    const dash = await agent.get(`/api/reports/dashboard?from=${day}&to=${day}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.sales.total).toBeGreaterThanOrEqual(200);
    expect(dash.body.data.profit).toBeTruthy();
    expect(dash.body.data.profit.grossProfit).toBeDefined();
    expect(dash.body.data.inventory.lowStock.some((p: { productId: string }) => p.productId === productId)).toBe(
      true,
    );

    const csv = await agent.get(`/api/reports/export?kind=sales&from=${day}&to=${day}`);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toMatch(/csv/);
    expect(csv.text).toContain("fecha");

    const emp = await login(empUser);
    const empDash = await emp.agent.get(`/api/reports/dashboard?from=${day}&to=${day}`);
    expect(empDash.status).toBe(200);
    expect(empDash.body.data.profit).toBeNull();

    const empExport = await emp.agent.get(`/api/reports/export?kind=sales&from=${day}&to=${day}`);
    expect(empExport.status).toBe(403);
  });
});
