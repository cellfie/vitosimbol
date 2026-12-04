import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const password = "TestPass123!";
const stamp = Date.now();
const adminUser = `prod_admin_${stamp}`;
const employeeUser = `prod_emp_${stamp}`;
const createdIds: string[] = [];
let adminId = "";
let employeeId = "";
let brandId = "";
let categoryId = "";
let unitId = "";

beforeAll(async () => {
  const adminRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  const empRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.EMPLOYEE } });
  const unit = await prisma.unit.findFirst({ where: { isActive: true } });
  if (!adminRole || !empRole || !unit) throw new Error("Seeds incompletos");
  unitId = unit.id;

  const brand = await prisma.brand.create({
    data: {
      id: randomUUID(),
      code: `TBR-${stamp}`,
      name: `Test brand ${stamp}`,
    },
  });
  brandId = brand.id;

  const category = await prisma.category.create({
    data: {
      id: randomUUID(),
      brandId,
      name: `Cat ${stamp}`,
      slug: `cat-${stamp}`,
    },
  });
  categoryId = category.id;

  const passwordHash = await hashPassword(password);
  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUser,
      fullName: "Products Admin",
      passwordHash,
      roleId: adminRole.id,
      isActive: true,
    },
  });
  adminId = admin.id;

  const employee = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: employeeUser,
      fullName: "Products Employee",
      passwordHash,
      roleId: empRole.id,
      isActive: true,
    },
  });
  employeeId = employee.id;
});

afterAll(async () => {
  if (createdIds.length) {
    await prisma.inventoryLot.deleteMany({ where: { productId: { in: createdIds } } });
    await prisma.inventoryMovement.deleteMany({ where: { productId: { in: createdIds } } });
    await prisma.inventoryBalance.deleteMany({ where: { productId: { in: createdIds } } });
    await prisma.productPriceHistory.deleteMany({ where: { productId: { in: createdIds } } });
    await prisma.product.deleteMany({ where: { id: { in: createdIds } } });
  }
  if (categoryId) {
    await prisma.category.deleteMany({ where: { id: categoryId } });
  }
  if (brandId) {
    await prisma.brand.deleteMany({ where: { id: brandId } });
  }
  for (const [id, username] of [
    [adminId, adminUser],
    [employeeId, employeeUser],
  ] as const) {
    if (!id) continue;
    await prisma.session.deleteMany({ where: { userId: id } });
    await prisma.loginAttempt.deleteMany({ where: { username } });
    await prisma.auditLog.deleteMany({ where: { actorId: id } });
    await prisma.user.delete({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function loginAs(username: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ username, password });
  expect(res.status).toBe(200);
  return { agent, csrf: res.body.data.csrfToken as string };
}

describe("products catalog", () => {
  it("admin can create product and employee cannot see cost", async () => {
    const admin = await loginAs(adminUser);

    const createRes = await admin.agent
      .post("/api/products")
      .set("X-CSRF-Token", admin.csrf)
      .send({
        brandId,
        categoryId,
        baseUnitId: unitId,
        name: "Jamón cocido prueba",
        sku: `SKU-${stamp}`,
        barcode: `779${stamp.toString().slice(-10)}`,
        costPrice: 1000,
        salePrice: 1800,
        minStock: 500,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.costPrice).toBe(1000);
    expect(createRes.body.data.salePrice).toBe(1800);
    createdIds.push(createRes.body.data.id);

    const employee = await loginAs(employeeUser);
    const listRes = await employee.agent.get("/api/products");
    expect(listRes.status).toBe(200);
    const listed = listRes.body.data.find((p: { id: string }) => p.id === createRes.body.data.id);
    expect(listed).toBeTruthy();
    expect(listed.costPrice).toBeUndefined();
    expect(listed.marginPercent).toBeUndefined();

    const forbidden = await employee.agent
      .post("/api/products")
      .set("X-CSRF-Token", employee.csrf)
      .send({
        brandId,
        baseUnitId: unitId,
        name: "No permitido",
        costPrice: 1,
        salePrice: 2,
      });
    expect(forbidden.status).toBe(403);
  });

  it("finds product by barcode", async () => {
    const admin = await loginAs(adminUser);
    const barcode = `BAR${Date.now()}`;
    const createRes = await admin.agent
      .post("/api/products")
      .set("X-CSRF-Token", admin.csrf)
      .send({
        brandId,
        baseUnitId: unitId,
        name: "Queso barcode",
        barcode,
        costPrice: 10,
        salePrice: 20,
      });
    expect(createRes.status).toBe(201);
    createdIds.push(createRes.body.data.id);

    const found = await admin.agent.get(`/api/products/by-barcode/${barcode}`);
    expect(found.status).toBe(200);
    expect(found.body.data.id).toBe(createRes.body.data.id);
  });
});
