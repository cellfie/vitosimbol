import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const adminUser = `inv_admin_${Date.now()}`;
const password = "TestPass123!";
let adminId = "";
let productId = "";
let brandId = "";
let unitId = "";

beforeAll(async () => {
  const adminRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  const brand = await prisma.brand.findFirst({ where: { code: "SIMBOL" } });
  const unit = await prisma.unit.findFirst({ where: { code: "G" } });
  if (!adminRole || !brand || !unit) throw new Error("Seeds incompletos");

  brandId = brand.id;
  unitId = unit.id;

  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUser,
      fullName: "Inventory Admin",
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
      name: `Producto inventario ${Date.now()}`,
      costPrice: 100,
      salePrice: 150,
      minStock: 50,
      trackExpiry: true,
      inventoryBalance: {
        create: {
          id: randomUUID(),
          quantity: 0,
          avgUnitCost: 100,
        },
      },
    },
  });
  productId = product.id;
});

afterAll(async () => {
  if (productId) {
    await prisma.inventoryLot.deleteMany({ where: { productId } });
    await prisma.inventoryMovement.deleteMany({ where: { productId } });
    await prisma.inventoryBalance.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } }).catch(() => undefined);
  }
  if (adminId) {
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

describe("inventory", () => {
  it("applies WAC on entries and blocks negative without flag", async () => {
    const { agent, csrf } = await login();

    const entry1 = await agent
      .post("/api/inventory/entries")
      .set("X-CSRF-Token", csrf)
      .send({
        productId,
        quantity: 100,
        unitCost: 100,
        reason: "Stock inicial prueba",
        type: "OPENING",
        expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
      });
    expect(entry1.status).toBe(201);
    expect(entry1.body.data.balance.quantity).toBe(100);
    expect(entry1.body.data.balance.avgUnitCost).toBe(100);

    const entry2 = await agent
      .post("/api/inventory/entries")
      .set("X-CSRF-Token", csrf)
      .send({
        productId,
        quantity: 100,
        unitCost: 200,
        reason: "Reposición",
        type: "PURCHASE_IN",
      });
    expect(entry2.status).toBe(201);
    expect(entry2.body.data.balance.quantity).toBe(200);
    expect(entry2.body.data.balance.avgUnitCost).toBe(150);

    const oversell = await agent
      .post("/api/inventory/waste")
      .set("X-CSRF-Token", csrf)
      .send({
        productId,
        quantity: 500,
        reason: "Merma excesiva",
        type: "WASTE",
      });
    expect(oversell.status).toBe(409);

    const waste = await agent
      .post("/api/inventory/waste")
      .set("X-CSRF-Token", csrf)
      .send({
        productId,
        quantity: 50,
        reason: "Merma controlada",
        type: "WASTE",
      });
    expect(waste.status).toBe(201);
    expect(waste.body.data.balance.quantity).toBe(150);

    const balances = await agent.get("/api/inventory/balances?includeZero=true");
    expect(balances.status).toBe(200);
    const row = balances.body.data.find((b: { productId: string }) => b.productId === productId);
    expect(row.quantity).toBe(150);
    expect(row.avgUnitCost).toBe(150);

    const lots = await agent.get(`/api/inventory/lots?productId=${productId}`);
    expect(lots.status).toBe(200);
    expect(lots.body.data.length).toBeGreaterThan(0);
  });
});
