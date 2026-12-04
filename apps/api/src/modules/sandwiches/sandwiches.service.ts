import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type {
  CreateSandwichRecipeInput,
  SandwichCostPreviewInput,
  SandwichRecipeItemInput,
  UpdateSandwichRecipeInput,
} from "@cabana/shared";
import {
  calculateGrossMarginPercent,
  calculateMarkupPercent,
  calculateSandwichSaleTotal,
  roundMoney,
  roundQty,
} from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";

type CostLine = {
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unitCost: number;
  lineCost: number;
  unitSalePrice: number;
  lineSaleSubtotal: number;
  unitSymbol: string;
  stockAvailable: number;
};

async function resolveItemCosts(items: SandwichRecipeItemInput[]): Promise<{
  lines: CostLine[];
  ingredientCost: number;
  ingredientSaleTotal: number;
}> {
  const ingredientIds = items.map((i) => i.ingredientId);
  const products = await prisma.product.findMany({
    where: { id: { in: ingredientIds }, isActive: true },
    include: {
      baseUnit: { select: { symbol: true } },
      inventoryBalance: true,
    },
  });
  const byId = new Map(products.map((p) => [p.id, p]));

  const lines: CostLine[] = [];
  let ingredientCost = 0;
  let ingredientSaleTotal = 0;

  // Si falta alguno, buscar nombre (aunque esté inactivo) para un error claro.
  const missingIds = ingredientIds.filter((id) => !byId.has(id));
  if (missingIds.length > 0) {
    const missing = await prisma.product.findMany({
      where: { id: { in: missingIds } },
      select: { id: true, name: true, isActive: true },
    });
    const label =
      missing.map((p) => p.name).join(", ") || missingIds.join(", ");
    throw new AppError(
      400,
      "INGREDIENT_NOT_FOUND",
      `Ingrediente no encontrado o inactivo: ${label}`,
    );
  }

  // No permitir que un sándwich sea ingrediente de otro.
  const sandwichProducts = await prisma.sandwichRecipe.findMany({
    where: { productId: { in: ingredientIds } },
    select: { productId: true, name: true },
  });
  if (sandwichProducts.length > 0) {
    throw new AppError(
      400,
      "INVALID_INGREDIENT",
      `No se puede usar un sándwich como ingrediente: ${sandwichProducts
        .map((s) => s.name)
        .join(", ")}`,
    );
  }

  for (const item of items) {
    const product = byId.get(item.ingredientId)!;
    const avg = product.inventoryBalance
      ? toNumber(product.inventoryBalance.avgUnitCost)
      : 0;
    const fallback = toNumber(product.costPrice);
    const unitCost = avg > 0 ? avg : fallback;
    const unitSalePrice = toNumber(product.salePrice);
    const quantity = roundQty(item.quantity);
    const lineCost = roundMoney(quantity * unitCost);
    const lineSaleSubtotal = roundMoney(quantity * unitSalePrice);
    ingredientCost = roundMoney(ingredientCost + lineCost);
    ingredientSaleTotal = roundMoney(ingredientSaleTotal + lineSaleSubtotal);
    lines.push({
      ingredientId: product.id,
      ingredientName: product.name,
      quantity,
      unitCost: roundQty(unitCost),
      lineCost,
      unitSalePrice: roundMoney(unitSalePrice),
      lineSaleSubtotal,
      unitSymbol: product.baseUnit.symbol,
      stockAvailable: product.inventoryBalance ? toNumber(product.inventoryBalance.quantity) : 0,
    });
  }

  return { lines, ingredientCost, ingredientSaleTotal };
}

function buildPricing(
  ingredientSaleTotal: number,
  ingredientCost: number,
  extraCost: number,
  finalPriceOverride?: number,
) {
  const totalCost = roundMoney(ingredientCost + extraCost);
  const suggestedPrice = calculateSandwichSaleTotal(ingredientSaleTotal, extraCost);
  const finalPrice = roundMoney(finalPriceOverride ?? suggestedPrice);
  if (!(finalPrice > 0)) {
    throw new AppError(
      400,
      "PRICE_REQUIRED",
      "El precio final debe ser mayor a 0. Revisá precios de venta de ingredientes o indicá un precio.",
    );
  }
  return {
    ingredientSaleTotal: roundMoney(ingredientSaleTotal),
    ingredientCost: roundMoney(ingredientCost),
    extraCost: roundMoney(extraCost),
    totalCost,
    /** Campo legado: ya no alimenta el cálculo de precio. */
    targetMarginPercent: 0,
    suggestedPrice,
    finalPrice,
    grossMarginPercent: calculateGrossMarginPercent(finalPrice, totalCost),
    markupPercent: calculateMarkupPercent(finalPrice, totalCost),
  };
}

async function generateSandwichSku(brandCode: string) {
  const prefix =
    brandCode.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "SND";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const stamp = Date.now().toString(36).toUpperCase();
    const suffix = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
    const sku = `${prefix}-S-${stamp}-${suffix}`.slice(0, 64);
    const exists = await prisma.product.findUnique({ where: { sku } });
    if (!exists) return sku;
  }
  throw new AppError(500, "SKU_GENERATE_FAILED", "No se pudo generar un SKU único");
}

function mapRecipe(
  recipe: {
    id: string;
    productId: string;
    name: string;
    description: string | null;
    targetMarginPercent: Prisma.Decimal;
    extraCost: Prisma.Decimal;
    suggestedPrice: Prisma.Decimal;
    finalPrice: Prisma.Decimal;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    product: {
      id: string;
      name: string;
      brandId: string;
      salePrice: Prisma.Decimal;
      costPrice: Prisma.Decimal;
      brand: { id: string; code: string; name: string };
      baseUnit: { id: string; code: string; symbol: string; name: string };
      inventoryBalance: { quantity: Prisma.Decimal; avgUnitCost: Prisma.Decimal } | null;
    };
    items: Array<{
      id: string;
      ingredientId: string;
      quantity: Prisma.Decimal;
      sortOrder: number;
      layerLabel: string;
      isOptional: boolean;
      ingredient: {
        id: string;
        name: string;
        costPrice: Prisma.Decimal;
        salePrice: Prisma.Decimal;
        baseUnit: { id: string; code: string; symbol: string; name: string };
        inventoryBalance: { quantity: Prisma.Decimal; avgUnitCost: Prisma.Decimal } | null;
      };
    }>;
  },
  includeSensitive: boolean,
) {
  const items = recipe.items
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item) => {
      const unitCost = item.ingredient.inventoryBalance
        ? toNumber(item.ingredient.inventoryBalance.avgUnitCost)
        : toNumber(item.ingredient.costPrice);
      const unitSalePrice = toNumber(item.ingredient.salePrice);
      const quantity = toNumber(item.quantity);
      const lineCost = roundMoney(quantity * unitCost);
      const lineSaleSubtotal = roundMoney(quantity * unitSalePrice);
      const base = {
        id: item.id,
        ingredientId: item.ingredientId,
        quantity,
        sortOrder: item.sortOrder,
        layerLabel: item.layerLabel,
        isOptional: item.isOptional,
        unitSalePrice: roundMoney(unitSalePrice),
        lineSaleSubtotal,
        ingredient: {
          id: item.ingredient.id,
          name: item.ingredient.name,
          baseUnit: item.ingredient.baseUnit,
          salePrice: roundMoney(unitSalePrice),
          stockAvailable: item.ingredient.inventoryBalance
            ? toNumber(item.ingredient.inventoryBalance.quantity)
            : 0,
        },
      };
      if (!includeSensitive) return base;
      return { ...base, unitCost: roundQty(unitCost), lineCost };
    });

  const extraCost = toNumber(recipe.extraCost);
  const ingredientSaleTotal = roundMoney(
    items.reduce((sum, item) => sum + item.lineSaleSubtotal, 0),
  );
  const ingredientCost = includeSensitive
    ? roundMoney(
        items.reduce((sum, item) => sum + (("lineCost" in item ? item.lineCost : 0) as number), 0),
      )
    : null;
  const totalCost =
    includeSensitive && ingredientCost !== null ? roundMoney(ingredientCost + extraCost) : null;
  const finalPrice = toNumber(recipe.finalPrice);
  const suggestedPrice = calculateSandwichSaleTotal(ingredientSaleTotal, extraCost);

  return {
    id: recipe.id,
    productId: recipe.productId,
    name: recipe.name,
    description: recipe.description,
    targetMarginPercent: toNumber(recipe.targetMarginPercent),
    extraCost,
    suggestedPrice,
    finalPrice,
    isActive: recipe.isActive,
    createdAt: recipe.createdAt,
    updatedAt: recipe.updatedAt,
    ingredientSaleTotal,
    ingredientCost: includeSensitive ? ingredientCost : undefined,
    totalCost: includeSensitive ? totalCost : undefined,
    grossMarginPercent:
      includeSensitive && totalCost !== null
        ? calculateGrossMarginPercent(finalPrice, totalCost)
        : undefined,
    markupPercent:
      includeSensitive && totalCost !== null
        ? calculateMarkupPercent(finalPrice, totalCost)
        : undefined,
    product: {
      id: recipe.product.id,
      name: recipe.product.name,
      brandId: recipe.product.brandId,
      brand: recipe.product.brand,
      baseUnit: recipe.product.baseUnit,
      salePrice: toNumber(recipe.product.salePrice),
    },
    items,
  };
}

const recipeInclude = {
  product: {
    include: {
      brand: { select: { id: true, code: true, name: true } },
      baseUnit: { select: { id: true, code: true, symbol: true, name: true } },
      inventoryBalance: true,
    },
  },
  items: {
    include: {
      ingredient: {
        include: {
          baseUnit: { select: { id: true, code: true, symbol: true, name: true } },
          inventoryBalance: true,
        },
      },
    },
  },
} as const;

export async function previewSandwichCost(
  input: SandwichCostPreviewInput,
  includeSensitive: boolean,
) {
  const { lines, ingredientCost, ingredientSaleTotal } = await resolveItemCosts(input.items);
  const pricing = buildPricing(
    ingredientSaleTotal,
    ingredientCost,
    input.extraCost ?? 0,
    input.finalPrice,
  );
  const publicLines = lines.map(
    ({
      ingredientId,
      ingredientName,
      quantity,
      unitSymbol,
      stockAvailable,
      unitSalePrice,
      lineSaleSubtotal,
      unitCost,
      lineCost,
    }) => ({
      ingredientId,
      ingredientName,
      quantity,
      unitSymbol,
      stockAvailable,
      unitSalePrice,
      lineSaleSubtotal,
      ...(includeSensitive ? { unitCost, lineCost } : {}),
    }),
  );
  if (!includeSensitive) {
    return {
      lines: publicLines,
      ingredientSaleTotal: pricing.ingredientSaleTotal,
      extraCost: pricing.extraCost,
      suggestedPrice: pricing.suggestedPrice,
      finalPrice: pricing.finalPrice,
      targetMarginPercent: pricing.targetMarginPercent,
    };
  }
  return { lines: publicLines, ...pricing };
}

type ListRecipeFilters = {
  q?: string;
  includeInactive?: boolean;
  status?: "active" | "inactive" | "all";
  page?: number;
  limit?: number;
  sortBy?: "name" | "finalPrice";
  sortDir?: "asc" | "desc";
};

export async function listRecipes(filters: ListRecipeFilters) {
  const isActive =
    filters.status === "active"
      ? true
      : filters.status === "inactive"
        ? false
        : filters.status === "all"
          ? undefined
          : filters.includeInactive
            ? undefined
            : true;

  const where: Prisma.SandwichRecipeWhereInput = {
    isActive,
    OR: filters.q
      ? [
          { name: { contains: filters.q } },
          { product: { name: { contains: filters.q } } },
        ]
      : undefined,
  };

  const sortDir = filters.sortDir === "desc" ? "desc" : "asc";
  const orderBy: Prisma.SandwichRecipeOrderByWithRelationInput[] =
    filters.sortBy === "finalPrice"
      ? [{ finalPrice: sortDir }, { name: "asc" }]
      : [{ name: sortDir }];

  const paginate = filters.page != null || filters.limit != null;
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(
    Math.max(1, filters.limit ?? (paginate ? 12 : 5000)),
    paginate ? 100 : 5000,
  );
  const skip = paginate ? (page - 1) * limit : 0;

  const [total, recipes] = await Promise.all([
    prisma.sandwichRecipe.count({ where }),
    prisma.sandwichRecipe.findMany({
      where,
      include: recipeInclude,
      orderBy,
      ...(paginate || filters.limit != null ? { skip, take: limit } : {}),
    }),
  ]);

  return {
    recipes,
    meta: {
      page: paginate ? page : 1,
      limit: paginate ? limit : total,
      total,
      totalPages: paginate ? Math.max(1, Math.ceil(total / limit)) : 1,
    },
  };
}

export async function getRecipe(id: string) {
  const recipe = await prisma.sandwichRecipe.findUnique({
    where: { id },
    include: recipeInclude,
  });
  if (!recipe) throw new AppError(404, "RECIPE_NOT_FOUND", "Receta no encontrada");
  return recipe;
}

export function serializeRecipes(
  recipes: Awaited<ReturnType<typeof listRecipes>>["recipes"],
  includeSensitive: boolean,
) {
  return recipes.map((r) => mapRecipe(r, includeSensitive));
}

export function serializeRecipe(
  recipe: Awaited<ReturnType<typeof getRecipe>>,
  includeSensitive: boolean,
) {
  return mapRecipe(recipe, includeSensitive);
}

export async function createRecipe(
  input: CreateSandwichRecipeInput,
  actorId: string,
  ip?: string | null,
) {
  await assertUniqueSandwichName(input.name);

  const { lines, ingredientCost, ingredientSaleTotal } = await resolveItemCosts(input.items);
  const pricing = buildPricing(
    ingredientSaleTotal,
    ingredientCost,
    input.extraCost ?? 0,
    input.finalPrice,
  );

  if (input.productId) {
    const existing = await prisma.sandwichRecipe.findUnique({
      where: { productId: input.productId },
    });
    if (existing) {
      throw new AppError(409, "RECIPE_EXISTS", "Ese producto ya tiene una receta de sándwich");
    }
    const product = await prisma.product.findUnique({ where: { id: input.productId } });
    if (!product || !product.isActive) {
      throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto sándwich no encontrado");
    }
  }

  const recipe = await prisma.$transaction(async (tx) => {
    let productId = input.productId;

    if (!productId && input.product) {
      productId = randomUUID();
      const unit = await tx.unit.findUnique({ where: { id: input.product.baseUnitId } });
      if (!unit) throw new AppError(400, "UNIT_NOT_FOUND", "Unidad base inválida");
      const brand = await tx.brand.findUnique({ where: { id: input.product.brandId } });
      if (!brand) throw new AppError(400, "BRAND_NOT_FOUND", "Marca inválida");
      if (brand.code !== "SIMBOL") {
        throw new AppError(
          400,
          "BRAND_INVALID",
          "Los sándwiches solo se crean con la marca Cabaña El Símbol",
        );
      }

      let categoryId = input.product.categoryId ?? null;
      if (!categoryId) {
        const sandwichesCategory = await tx.category.findFirst({
          where: {
            brandId: brand.id,
            OR: [{ slug: "sandwiches" }, { name: "Sándwiches" }],
            isActive: true,
          },
        });
        categoryId = sandwichesCategory?.id ?? null;
      }

      const sku =
        input.product.sku?.trim() || (await generateSandwichSku(brand.code));

      await tx.product.create({
        data: {
          id: productId,
          brandId: input.product.brandId,
          categoryId,
          baseUnitId: input.product.baseUnitId,
          name: input.product.name,
          description: input.product.description ?? null,
          sku,
          barcode: input.product.barcode ?? null,
          costPrice: new Prisma.Decimal(pricing.totalCost),
          salePrice: new Prisma.Decimal(pricing.finalPrice),
          minStock: new Prisma.Decimal(input.product.minStock ?? 0),
          trackExpiry: Boolean(input.product.trackExpiry),
          inventoryBalance: {
            create: {
              id: randomUUID(),
              quantity: new Prisma.Decimal(0),
              intactUnits: new Prisma.Decimal(0),
              avgUnitCost: new Prisma.Decimal(pricing.totalCost),
            },
          },
          priceHistory: {
            create: {
              id: randomUUID(),
              costPrice: new Prisma.Decimal(pricing.totalCost),
              salePrice: new Prisma.Decimal(pricing.finalPrice),
              changedBy: actorId,
              reason: "Alta receta sándwich",
            },
          },
        },
      });
    } else if (productId) {
      await tx.product.update({
        where: { id: productId },
        data: {
          costPrice: new Prisma.Decimal(pricing.totalCost),
          salePrice: new Prisma.Decimal(pricing.finalPrice),
        },
      });
      await tx.productPriceHistory.create({
        data: {
          id: randomUUID(),
          productId,
          costPrice: new Prisma.Decimal(pricing.totalCost),
          salePrice: new Prisma.Decimal(pricing.finalPrice),
          changedBy: actorId,
          reason: "Alta receta sándwich",
        },
      });
    }

    if (!productId) {
      throw new AppError(400, "PRODUCT_REQUIRED", "Producto sándwich requerido");
    }

    const recipeId = randomUUID();
    return tx.sandwichRecipe.create({
      data: {
        id: recipeId,
        productId,
        name: input.name,
        description: input.description ?? null,
        targetMarginPercent: new Prisma.Decimal(input.targetMarginPercent ?? 0),
        extraCost: new Prisma.Decimal(pricing.extraCost),
        suggestedPrice: new Prisma.Decimal(pricing.suggestedPrice),
        finalPrice: new Prisma.Decimal(pricing.finalPrice),
        items: {
          create: input.items.map((item, index) => ({
            id: randomUUID(),
            ingredientId: item.ingredientId,
            quantity: new Prisma.Decimal(roundQty(item.quantity)),
            sortOrder: item.sortOrder ?? index,
            layerLabel: item.layerLabel ?? "extra",
            isOptional: Boolean(item.isOptional),
          })),
        },
      },
      include: recipeInclude,
    });
  });

  await writeAuditLog({
    actorId,
    action: "sandwich.recipe.create",
    entityType: "sandwich_recipe",
    entityId: recipe.id,
    summary: `Receta creada: ${recipe.name}`,
    metadata: {
      productId: recipe.productId,
      ingredientSaleTotal: pricing.ingredientSaleTotal,
      totalCost: pricing.totalCost,
      finalPrice: pricing.finalPrice,
      ingredients: lines.length,
    },
    ipAddress: ip,
  });

  return recipe;
}

export async function updateRecipe(
  id: string,
  input: UpdateSandwichRecipeInput,
  actorId: string,
  ip?: string | null,
) {
  const existing = await getRecipe(id);

  const definedKeys = (Object.keys(input) as (keyof UpdateSandwichRecipeInput)[]).filter(
    (key) => input[key] !== undefined,
  );
  const onlyStatusChange =
    definedKeys.length === 1 &&
    definedKeys[0] === "isActive" &&
    input.isActive !== undefined;

  if (onlyStatusChange) {
    const recipe = await prisma.$transaction(async (tx) => {
      const updated = await tx.sandwichRecipe.update({
        where: { id },
        data: { isActive: input.isActive },
        include: recipeInclude,
      });
      await tx.product.update({
        where: { id: existing.productId },
        data: { isActive: Boolean(input.isActive) },
      });
      return updated;
    });
    await writeAuditLog({
      actorId,
      action: input.isActive ? "sandwich.recipe.activate" : "sandwich.recipe.deactivate",
      entityType: "sandwich_recipe",
      entityId: id,
      summary: input.isActive
        ? `Receta activada: ${recipe.name}`
        : `Receta desactivada: ${recipe.name}`,
      ipAddress: ip,
    });
    return recipe;
  }

  if (input.name !== undefined && input.name.trim() !== existing.name) {
    await assertUniqueSandwichName(input.name, id);
  }
  const nextItems = input.items ?? existing.items.map((item) => ({
    ingredientId: item.ingredientId,
    quantity: toNumber(item.quantity),
    sortOrder: item.sortOrder,
    layerLabel: item.layerLabel as SandwichRecipeItemInput["layerLabel"],
    isOptional: item.isOptional,
  }));

  const { ingredientCost, ingredientSaleTotal } = await resolveItemCosts(nextItems);
  const extraCost = input.extraCost ?? toNumber(existing.extraCost);
  // Recalcular (payload vacío) refresca el precio con precios de venta actuales.
  // En el resto de updates, si no mandan finalPrice se conserva el override manual.
  const finalPriceOverride =
    input.finalPrice !== undefined
      ? input.finalPrice
      : definedKeys.length === 0
        ? undefined
        : toNumber(existing.finalPrice);
  const pricing = buildPricing(
    ingredientSaleTotal,
    ingredientCost,
    extraCost,
    finalPriceOverride,
  );

  const recipe = await prisma.$transaction(async (tx) => {
    if (input.items) {
      await tx.sandwichRecipeItem.deleteMany({ where: { recipeId: id } });
      await tx.sandwichRecipeItem.createMany({
        data: input.items.map((item, index) => ({
          id: randomUUID(),
          recipeId: id,
          ingredientId: item.ingredientId,
          quantity: new Prisma.Decimal(roundQty(item.quantity)),
          sortOrder: item.sortOrder ?? index,
          layerLabel: item.layerLabel ?? "extra",
          isOptional: Boolean(item.isOptional),
        })),
      });
    }

    const updated = await tx.sandwichRecipe.update({
      where: { id },
      data: {
        name: input.name ?? undefined,
        description: input.description === undefined ? undefined : input.description,
        targetMarginPercent: new Prisma.Decimal(input.targetMarginPercent ?? 0),
        extraCost: new Prisma.Decimal(pricing.extraCost),
        suggestedPrice: new Prisma.Decimal(pricing.suggestedPrice),
        finalPrice: new Prisma.Decimal(pricing.finalPrice),
        isActive: input.isActive,
      },
      include: recipeInclude,
    });

    if (input.isActive === false) {
      await tx.product.update({
        where: { id: existing.productId },
        data: { isActive: false },
      });
    } else if (input.isActive === true) {
      await tx.product.update({
        where: { id: existing.productId },
        data: { isActive: true },
      });
    }

    if (input.syncProductPrice !== false) {
      await tx.product.update({
        where: { id: existing.productId },
        data: {
          costPrice: new Prisma.Decimal(pricing.totalCost),
          salePrice: new Prisma.Decimal(pricing.finalPrice),
          name: input.name ?? undefined,
          description:
            input.description === undefined ? undefined : input.description,
        },
      });
      await tx.productPriceHistory.create({
        data: {
          id: randomUUID(),
          productId: existing.productId,
          costPrice: new Prisma.Decimal(pricing.totalCost),
          salePrice: new Prisma.Decimal(pricing.finalPrice),
          changedBy: actorId,
          reason: "Actualización receta sándwich",
        },
      });
    }

    return updated;
  });

  await writeAuditLog({
    actorId,
    action: "sandwich.recipe.update",
    entityType: "sandwich_recipe",
    entityId: id,
    summary: `Receta actualizada: ${recipe.name}`,
    metadata: { totalCost: pricing.totalCost, finalPrice: pricing.finalPrice },
    ipAddress: ip,
  });

  return recipe;
}

export async function recalculateRecipe(id: string, actorId: string, ip?: string | null) {
  return updateRecipe(id, {}, actorId, ip);
}

async function assertUniqueSandwichName(name: string, excludeRecipeId?: string) {
  const trimmed = name.trim();
  const candidates = await prisma.sandwichRecipe.findMany({
    where: excludeRecipeId ? { NOT: { id: excludeRecipeId } } : undefined,
    select: { id: true, name: true },
  });
  const clash = candidates.find(
    (r) => r.name.trim().toLowerCase() === trimmed.toLowerCase(),
  );
  if (clash) {
    throw new AppError(409, "NAME_EXISTS", "Ya existe un sándwich con ese nombre");
  }
}

async function isRecipeUsed(recipeId: string, productId: string) {
  const [saleCount, snapshotCount, orderCount, purchaseCount] = await Promise.all([
    prisma.saleItem.count({
      where: {
        OR: [
          { sandwichRecipeId: recipeId },
          { productId, itemType: "SANDWICH_MADE_TO_ORDER" },
        ],
      },
    }),
    prisma.sandwichSaleSnapshot.count({ where: { recipeId } }),
    prisma.orderItem.count({ where: { productId } }),
    prisma.purchaseItem.count({ where: { productId } }),
  ]);
  return saleCount > 0 || snapshotCount > 0 || orderCount > 0 || purchaseCount > 0;
}

/**
 * Si nunca se usó en ventas → elimina receta + producto.
 * Si ya tiene ventas/snapshots → desactiva receta y producto.
 */
export async function removeRecipe(id: string, actorId: string, ip?: string | null) {
  const recipe = await getRecipe(id);
  const used = await isRecipeUsed(id, recipe.productId);

  if (used) {
    await prisma.$transaction(async (tx) => {
      await tx.sandwichRecipe.update({
        where: { id },
        data: { isActive: false },
      });
      await tx.product.update({
        where: { id: recipe.productId },
        data: { isActive: false },
      });
    });

    await writeAuditLog({
      actorId,
      action: "sandwich.recipe.deactivate",
      entityType: "sandwich_recipe",
      entityId: id,
      summary: `Receta desactivada (ya usada en ventas): ${recipe.name}`,
      ipAddress: ip,
    });

    const updated = await getRecipe(id);
    return { action: "deactivated" as const, recipe: updated };
  }

  await prisma.$transaction(async (tx) => {
    await tx.sandwichRecipeItem.deleteMany({ where: { recipeId: id } });
    await tx.sandwichRecipe.delete({ where: { id } });
    await tx.inventoryLot.deleteMany({ where: { productId: recipe.productId } });
    await tx.inventoryMovement.deleteMany({ where: { productId: recipe.productId } });
    await tx.inventoryBalance.deleteMany({ where: { productId: recipe.productId } });
    await tx.productPriceHistory.deleteMany({ where: { productId: recipe.productId } });
    await tx.product.delete({ where: { id: recipe.productId } });
  });

  await writeAuditLog({
    actorId,
    action: "sandwich.recipe.delete",
    entityType: "sandwich_recipe",
    entityId: id,
    summary: `Receta eliminada: ${recipe.name}`,
    ipAddress: ip,
  });

  return { action: "deleted" as const, recipe: null };
}
