import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES, calculateSandwichSaleTotal, roundMoney } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const adminUser = `sw_admin_${Date.now()}`;
const password = "TestPass123!";
let adminId = "";
let brandId = "";
let unitId = "";
let panId = "";
let jamonId = "";
let quesoId = "";
let recipeId = "";
let sandwichProductId = "";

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
      fullName: "Sandwich Admin",
      passwordHash: await hashPassword(password),
      roleId: adminRole.id,
      isActive: true,
    },
  });
  adminId = admin.id;

  async function createIngredient(name: string, cost: number, salePrice: number) {
    return prisma.product.create({
      data: {
        id: randomUUID(),
        brandId,
        baseUnitId: unitId,
        name,
        costPrice: cost,
        salePrice,
        inventoryBalance: {
          create: {
            id: randomUUID(),
            quantity: 0,
            avgUnitCost: cost,
          },
        },
      },
    });
  }

  panId = (await createIngredient(`Pan test ${Date.now()}`, 50, 80)).id;
  jamonId = (await createIngredient(`Jamón test ${Date.now()}`, 100, 150)).id;
  quesoId = (await createIngredient(`Queso test ${Date.now()}`, 80, 120)).id;
});

afterAll(async () => {
  if (recipeId) {
    await prisma.sandwichRecipeItem.deleteMany({ where: { recipeId } });
    await prisma.sandwichRecipe.deleteMany({ where: { id: recipeId } });
  }
  const productIds = [panId, jamonId, quesoId, sandwichProductId].filter(Boolean);
  for (const productId of productIds) {
    await prisma.inventoryLot.deleteMany({ where: { productId } });
    await prisma.inventoryMovement.deleteMany({ where: { productId } });
    await prisma.inventoryBalance.deleteMany({ where: { productId } });
    await prisma.productPriceHistory.deleteMany({ where: { productId } });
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

async function stockEntry(
  agent: ReturnType<typeof request.agent>,
  csrf: string,
  productId: string,
  quantity: number,
  unitCost: number,
) {
  const res = await agent
    .post("/api/inventory/entries")
    .set("X-CSRF-Token", csrf)
    .send({ productId, quantity, unitCost, reason: "Stock test sándwich" });
  expect(res.status).toBe(201);
}

describe("sandwiches", () => {
  it("creates recipe priced from ingredient sale prices + extra", async () => {
    const { agent, csrf } = await login();
    await stockEntry(agent, csrf, panId, 1000, 50);
    await stockEntry(agent, csrf, jamonId, 1000, 100);
    await stockEntry(agent, csrf, quesoId, 1000, 80);

    // sale: 80*80 + 50*150 + 40*120 + extra 200 = 6400 + 7500 + 4800 + 200 = 18900
    const res = await agent
      .post("/api/sandwiches/recipes")
      .set("X-CSRF-Token", csrf)
      .send({
        name: "Jamón y queso test",
        extraCost: 200,
        product: {
          brandId,
          baseUnitId: unitId,
          name: "Sándwich jamón y queso test",
        },
        items: [
          { ingredientId: panId, quantity: 80, layerLabel: "pan", sortOrder: 0 },
          { ingredientId: jamonId, quantity: 50, layerLabel: "fiambre", sortOrder: 1 },
          { ingredientId: quesoId, quantity: 40, layerLabel: "queso", sortOrder: 2 },
        ],
      });

    expect(res.status).toBe(201);
    recipeId = res.body.data.id;
    sandwichProductId = res.body.data.productId;

    const ingredientSaleTotal = roundMoney(80 * 80 + 50 * 150 + 40 * 120);
    const suggested = calculateSandwichSaleTotal(ingredientSaleTotal, 200);
    const ingredientCost = 80 * 50 + 50 * 100 + 40 * 80;
    const totalCost = ingredientCost + 200;

    expect(res.body.data.ingredientSaleTotal).toBe(ingredientSaleTotal);
    expect(res.body.data.suggestedPrice).toBe(suggested);
    expect(res.body.data.finalPrice).toBe(suggested);
    expect(res.body.data.totalCost).toBe(totalCost);
    expect(res.body.data.items).toHaveLength(3);
    expect(res.body.data.items[0].lineSaleSubtotal).toBe(roundMoney(80 * 80));
  });
});
