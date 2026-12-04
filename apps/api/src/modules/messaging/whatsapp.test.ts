import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const adminUser = `wa_admin_${Date.now()}`;
const password = "TestPass123!";
let adminId = "";
let productId = "";
let customerId = "";
let saleId = "";
let brandId = "";
let unitId = "";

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
      closingNotes: "Cierre forzado por test whatsapp",
    },
  });

  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUser,
      fullName: "WhatsApp Admin",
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
      name: `Prod WA ${Date.now()}`,
      costPrice: 40,
      salePrice: 100,
      minStock: 0,
      inventoryBalance: {
        create: { id: randomUUID(), quantity: 50, avgUnitCost: 40 },
      },
    },
  });
  productId = product.id;

  const customer = await prisma.customer.create({
    data: {
      id: randomUUID(),
      code: `C-WA${Date.now().toString().slice(-4)}`,
      name: "Cliente WhatsApp",
      phone: "3815559999",
      creditEnabled: true,
      creditLimit: 5000,
      currentBalance: 250,
      isActive: true,
    },
  });
  customerId = customer.id;
});

afterAll(async () => {
  if (saleId) {
    await prisma.salePayment.deleteMany({ where: { saleId } });
    await prisma.saleItem.deleteMany({ where: { saleId } });
    await prisma.sale.delete({ where: { id: saleId } }).catch(() => undefined);
  }
  if (customerId) {
    await prisma.customerLedger.deleteMany({ where: { customerId } });
    await prisma.customer.delete({ where: { id: customerId } }).catch(() => undefined);
  }
  if (productId) {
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

describe("whatsapp compose", () => {
  it("composes sale ticket + wa link and customer debt messages", async () => {
    const { agent, csrf } = await login();

    const open = await agent
      .post("/api/pos/shift/open")
      .set("x-csrf-token", csrf)
      .send({ openingFloat: 500 });
    expect(open.status).toBe(201);

    const sale = await agent
      .post("/api/pos/sales")
      .set("x-csrf-token", csrf)
      .send({
        customerId,
        customerName: "Cliente WhatsApp",
        items: [{ productId, quantity: 1 }],
        payments: [{ paymentMethodCode: "CASH", amount: 100, tenderedAmount: 100 }],
        idempotencyKey: `wa-sale-${Date.now()}`,
      });
    expect(sale.status).toBe(201);
    saleId = sale.body.data.id;

    const ticket = await agent.get(`/api/pos/sales/${saleId}/ticket`);
    expect(ticket.status).toBe(200);
    expect(ticket.body.data.businessName).toBeTruthy();
    expect(ticket.body.data.headerText).toBeTruthy();
    expect(ticket.body.data.paperWidthMm).toBeGreaterThan(0);

    const waSale = await agent
      .post(`/api/pos/sales/${saleId}/whatsapp`)
      .set("x-csrf-token", csrf)
      .send({});
    expect(waSale.status).toBe(200);
    expect(waSale.body.data.templateCode).toBe("SALE");
    expect(waSale.body.data.waUrl).toContain("wa.me/");
    expect(waSale.body.data.message).toContain("Cliente WhatsApp");

    const waDebt = await agent
      .post(`/api/customers/${customerId}/whatsapp`)
      .set("x-csrf-token", csrf)
      .send({ templateCode: "DEBT" });
    expect(waDebt.status).toBe(200);
    expect(waDebt.body.data.templateCode).toBe("DEBT");
    expect(waDebt.body.data.message).toMatch(/250|\$/);
    expect(waDebt.body.data.missingPhone).toBe(false);
  });
});
