import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  calcMarginPercent,
  type CreateProductInput,
  type UpdateProductInput,
} from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { toNumber } from "../catalog/catalog.utils.js";
import { applyInventoryMovementInTx } from "../inventory/inventory.engine.js";

type ListFilters = {
  brandId?: string;
  categoryId?: string;
  q?: string;
  includeInactive?: boolean;
  /** active | inactive | all — tiene prioridad sobre includeInactive */
  status?: "active" | "inactive" | "all";
  page?: number;
  limit?: number;
  sortBy?: "name" | "salePrice" | "brand";
  sortDir?: "asc" | "desc";
  minSalePrice?: number;
  maxSalePrice?: number;
};

async function generateUniqueSku(brandCode: string) {
  const prefix = brandCode.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "PRD";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const stamp = Date.now().toString(36).toUpperCase();
    const suffix = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
    const sku = `${prefix}-${stamp}-${suffix}`.slice(0, 64);
    const exists = await prisma.product.findUnique({ where: { sku } });
    if (!exists) return sku;
  }
  throw new AppError(500, "SKU_GENERATE_FAILED", "No se pudo generar un SKU único");
}

function mapProduct(
  product: {
    id: string;
    brandId: string;
    categoryId: string | null;
    baseUnitId: string;
    name: string;
    description: string | null;
    sku: string | null;
    barcode: string | null;
    costPrice: Prisma.Decimal;
    salePrice: Prisma.Decimal;
    unitSalePrice: Prisma.Decimal | null;
    minStock: Prisma.Decimal;
    dualMode: boolean;
    unitWeight: Prisma.Decimal | null;
    trackExpiry: boolean;
    isActive: boolean;
    imageUrl: string | null;
    createdAt: Date;
    updatedAt: Date;
    brand: { id: string; code: string; name: string };
    category: { id: string; name: string; parentId: string | null } | null;
    baseUnit: { id: string; code: string; name: string; symbol: string };
  },
  includeSensitive: boolean,
) {
  const costPrice = toNumber(product.costPrice);
  const salePrice = toNumber(product.salePrice);

  return {
    id: product.id,
    brandId: product.brandId,
    brand: product.brand,
    categoryId: product.categoryId,
    category: product.category,
    baseUnitId: product.baseUnitId,
    baseUnit: product.baseUnit,
    name: product.name,
    description: product.description,
    sku: product.sku,
    barcode: product.barcode,
    salePrice,
    unitSalePrice: product.unitSalePrice != null ? toNumber(product.unitSalePrice) : null,
    costPrice: includeSensitive ? costPrice : undefined,
    marginPercent: includeSensitive ? calcMarginPercent(costPrice, salePrice) : undefined,
    minStock: toNumber(product.minStock),
    dualMode: product.dualMode,
    unitWeight: product.unitWeight != null ? toNumber(product.unitWeight) : null,
    trackExpiry: product.trackExpiry,
    isActive: product.isActive,
    imageUrl: product.imageUrl,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

const productInclude = {
  brand: { select: { id: true, code: true, name: true } },
  category: { select: { id: true, name: true, parentId: true } },
  baseUnit: { select: { id: true, code: true, name: true, symbol: true } },
};

async function assertCatalogRefs(input: {
  brandId: string;
  categoryId?: string | null;
  baseUnitId: string;
}) {
  const brand = await prisma.brand.findUnique({ where: { id: input.brandId } });
  if (!brand?.isActive) {
    throw new AppError(400, "BRAND_INVALID", "Marca inválida");
  }

  const unit = await prisma.unit.findUnique({ where: { id: input.baseUnitId } });
  if (!unit?.isActive) {
    throw new AppError(400, "UNIT_INVALID", "Unidad base inválida");
  }

  if (input.categoryId) {
    const category = await prisma.category.findUnique({ where: { id: input.categoryId } });
    if (!category || category.brandId !== input.brandId || !category.isActive) {
      throw new AppError(400, "CATEGORY_INVALID", "Categoría inválida para la marca");
    }
  }
}

/** Modo dual siempre pesa en kg (cuartas = unidades intactas de ese peso). */
async function resolveDualBaseUnitId(preferredUnitId?: string | null) {
  const kg = await prisma.unit.findFirst({
    where: { code: "KG", isActive: true },
    select: { id: true },
  });
  if (!kg) {
    throw new AppError(
      500,
      "KG_UNIT_MISSING",
      "Falta la unidad Kilogramo en el catálogo. Corré el seed de unidades.",
    );
  }
  if (preferredUnitId && preferredUnitId !== kg.id) {
    const preferred = await prisma.unit.findUnique({
      where: { id: preferredUnitId },
      select: { code: true },
    });
    if (preferred?.code === "KG") return preferredUnitId;
  }
  return kg.id;
}

function resolveIsActiveFilter(filters: ListFilters): boolean | undefined {
  if (filters.status === "active") return true;
  if (filters.status === "inactive") return false;
  if (filters.status === "all") return undefined;
  return filters.includeInactive ? undefined : true;
}

export async function listProducts(filters: ListFilters, includeSensitive: boolean) {
  const where: Prisma.ProductWhereInput = {
    brandId: filters.brandId,
    categoryId: filters.categoryId,
    isActive: resolveIsActiveFilter(filters),
    OR: filters.q
      ? [
          { name: { contains: filters.q } },
          { sku: { contains: filters.q } },
          { barcode: { contains: filters.q } },
        ]
      : undefined,
    salePrice:
      filters.minSalePrice != null || filters.maxSalePrice != null
        ? {
            gte:
              filters.minSalePrice != null
                ? new Prisma.Decimal(filters.minSalePrice)
                : undefined,
            lte:
              filters.maxSalePrice != null
                ? new Prisma.Decimal(filters.maxSalePrice)
                : undefined,
          }
        : undefined,
  };

  const sortDir = filters.sortDir === "desc" ? "desc" : "asc";
  const orderBy: Prisma.ProductOrderByWithRelationInput[] =
    filters.sortBy === "salePrice"
      ? [{ salePrice: sortDir }, { name: "asc" }]
      : filters.sortBy === "brand"
        ? [{ brand: { name: sortDir } }, { name: "asc" }]
        : [{ name: sortDir }];

  const paginate = filters.page != null || filters.limit != null;
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(Math.max(1, filters.limit ?? (paginate ? 12 : 5000)), paginate ? 100 : 5000);
  const skip = paginate ? (page - 1) * limit : 0;

  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      include: productInclude,
      orderBy,
      ...(paginate || filters.limit != null ? { skip, take: limit } : {}),
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    data: products.map((p) => mapProduct(p, includeSensitive)),
    meta: {
      page: paginate ? page : 1,
      limit: paginate ? limit : total,
      total,
      totalPages: paginate ? totalPages : 1,
    },
  };
}

export async function getProductById(id: string, includeSensitive: boolean) {
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      ...productInclude,
      priceHistory: {
        orderBy: { createdAt: "desc" },
        take: 20,
      },
    },
  });
  if (!product) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  }

  return {
    ...mapProduct(product, includeSensitive),
    priceHistory: includeSensitive
      ? product.priceHistory.map((h) => ({
          id: h.id,
          costPrice: toNumber(h.costPrice),
          salePrice: toNumber(h.salePrice),
          reason: h.reason,
          changedBy: h.changedBy,
          createdAt: h.createdAt,
        }))
      : undefined,
  };
}

export async function findProductByBarcode(barcode: string, includeSensitive: boolean) {
  const code = barcode.trim();
  const product = await prisma.product.findFirst({
    where: {
      barcode: code,
      isActive: true,
    },
    include: productInclude,
  });
  if (!product) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "No se encontró producto con ese código");
  }
  return mapProduct(product, includeSensitive);
}

export async function createProduct(
  input: CreateProductInput,
  actorId: string,
  ipAddress?: string | null,
  includeSensitive = true,
) {
  const dualMode = Boolean(input.dualMode);
  const unitWeight = dualMode ? (input.unitWeight ?? null) : null;
  const unitSalePrice = dualMode ? (input.unitSalePrice ?? null) : null;
  const initialStock = input.initialStock ?? 0;
  const initialIntact = dualMode ? (input.initialIntactUnits ?? 0) : 0;

  if (dualMode && (unitWeight == null || unitWeight <= 0)) {
    throw new AppError(400, "UNIT_WEIGHT_REQUIRED", "Indicá el peso de una unidad intacta");
  }
  if (dualMode && (unitSalePrice == null || unitSalePrice < 0)) {
    throw new AppError(400, "UNIT_SALE_PRICE_REQUIRED", "Indicá el precio por cuarta");
  }

  const baseUnitId = dualMode
    ? await resolveDualBaseUnitId(input.baseUnitId)
    : input.baseUnitId;

  await assertCatalogRefs({
    brandId: input.brandId,
    categoryId: input.categoryId,
    baseUnitId,
  });

  if (input.sku) {
    const exists = await prisma.product.findUnique({ where: { sku: input.sku } });
    if (exists) throw new AppError(409, "SKU_EXISTS", "El SKU ya está en uso");
  }
  if (input.barcode) {
    const exists = await prisma.product.findUnique({ where: { barcode: input.barcode } });
    if (exists) throw new AppError(409, "BARCODE_EXISTS", "El código de barras ya está en uso");
  }

  const brandForSku = await prisma.brand.findUnique({
    where: { id: input.brandId },
    select: { code: true },
  });
  const sku =
    input.sku?.trim() ||
    (await generateUniqueSku(brandForSku?.code ?? "PRD"));

  const productId = randomUUID();

  const product = await prisma.$transaction(async (tx) => {
    await tx.product.create({
      data: {
        id: productId,
        brandId: input.brandId,
        categoryId: input.categoryId ?? null,
        baseUnitId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        sku,
        barcode: input.barcode?.trim() || null,
        costPrice: new Prisma.Decimal(input.costPrice),
        salePrice: new Prisma.Decimal(input.salePrice),
        unitSalePrice: unitSalePrice != null ? new Prisma.Decimal(unitSalePrice) : null,
        minStock: new Prisma.Decimal(input.minStock ?? 0),
        dualMode,
        unitWeight: unitWeight != null ? new Prisma.Decimal(unitWeight) : null,
        trackExpiry: input.trackExpiry ?? false,
        isActive: input.isActive ?? true,
        imageUrl: input.imageUrl ?? null,
        priceHistory: {
          create: {
            id: randomUUID(),
            costPrice: new Prisma.Decimal(input.costPrice),
            salePrice: new Prisma.Decimal(input.salePrice),
            changedBy: actorId,
            reason: "Alta de producto",
          },
        },
        inventoryBalance: {
          create: {
            id: randomUUID(),
            quantity: new Prisma.Decimal(0),
            intactUnits: new Prisma.Decimal(0),
            avgUnitCost: new Prisma.Decimal(input.costPrice),
          },
        },
      },
    });

    if (initialIntact > 0) {
      await applyInventoryMovementInTx(tx, {
        productId,
        type: "OPENING",
        quantityChange: 0,
        intactUnitsChange: initialIntact,
        unitCost: input.costPrice,
        reason: "Unidades intactas iniciales al alta del producto",
        createdById: actorId,
      });
    }

    if (initialStock > 0) {
      await applyInventoryMovementInTx(tx, {
        productId,
        type: "OPENING",
        quantityChange: initialStock,
        unitCost: input.costPrice,
        reason: dualMode
          ? "Stock abierto inicial al alta del producto"
          : "Stock inicial al alta del producto",
        expiresAt: input.initialExpiresAt ?? null,
        createdById: actorId,
      });
    }

    return tx.product.findUniqueOrThrow({
      where: { id: productId },
      include: productInclude,
    });
  });

  await writeAuditLog({
    actorId,
    action: "products.create",
    entityType: "product",
    entityId: product.id,
    summary:
      initialStock > 0 || initialIntact > 0
        ? `Producto creado: ${product.name} (stock inicial)`
        : `Producto creado: ${product.name}`,
    ipAddress,
  });

  return mapProduct(product, includeSensitive);
}

export async function updateProduct(
  id: string,
  input: UpdateProductInput,
  actorId: string,
  ipAddress?: string | null,
  includeSensitive = true,
) {
  const existing = await prisma.product.findUnique({
    where: { id },
    include: {
      inventoryBalance: true,
      sandwichRecipe: { select: { id: true, name: true, isActive: true } },
    },
  });
  if (!existing) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  }

  const definedKeys = (Object.keys(input) as (keyof UpdateProductInput)[]).filter(
    (key) => input[key] !== undefined,
  );
  const onlyStatusChange =
    definedKeys.length === 1 && definedKeys[0] === "isActive" && input.isActive !== undefined;

  // Activar/desactivar: no revalidar dual mode ni catálogo (evita 400 silenciosos en UI).
  if (onlyStatusChange) {
    if (input.isActive === true) {
      const brand = await prisma.brand.findUnique({ where: { id: existing.brandId } });
      if (!brand?.isActive) {
        throw new AppError(
          400,
          "BRAND_INACTIVE",
          "No se puede activar: la marca del producto está inactiva",
        );
      }
      const unit = await prisma.unit.findUnique({ where: { id: existing.baseUnitId } });
      if (!unit?.isActive) {
        throw new AppError(
          400,
          "UNIT_INACTIVE",
          "No se puede activar: la unidad base está inactiva",
        );
      }
    }

    const product = await prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({
        where: { id },
        data: { isActive: input.isActive },
        include: productInclude,
      });
      await tx.sandwichRecipe.updateMany({
        where: { productId: id },
        data: { isActive: Boolean(input.isActive) },
      });
      return updated;
    });

    const activating = Boolean(input.isActive);
    await writeAuditLog({
      actorId,
      action: activating ? "products.activate" : "products.deactivate",
      entityType: "product",
      entityId: product.id,
      summary: activating
        ? `Producto activado: ${product.name}`
        : `Producto desactivado: ${product.name}`,
      ipAddress,
    });

    return mapProduct(product, includeSensitive);
  }

  const brandId = input.brandId ?? existing.brandId;
  const nextDualPreview =
    input.dualMode === undefined ? existing.dualMode : Boolean(input.dualMode);
  const baseUnitId = nextDualPreview
    ? await resolveDualBaseUnitId(input.baseUnitId ?? existing.baseUnitId)
    : (input.baseUnitId ?? existing.baseUnitId);

  await assertCatalogRefs({
    brandId,
    categoryId: input.categoryId === undefined ? existing.categoryId : input.categoryId,
    baseUnitId,
  });

  if (input.sku) {
    const clash = await prisma.product.findFirst({
      where: { sku: input.sku.trim(), NOT: { id } },
    });
    if (clash) throw new AppError(409, "SKU_EXISTS", "El SKU ya está en uso");
  }
  if (input.barcode) {
    const clash = await prisma.product.findFirst({
      where: { barcode: input.barcode.trim(), NOT: { id } },
    });
    if (clash) throw new AppError(409, "BARCODE_EXISTS", "El código de barras ya está en uso");
  }

  const nextCost = input.costPrice ?? toNumber(existing.costPrice);
  const nextSale = input.salePrice ?? toNumber(existing.salePrice);
  const priceChanged =
    nextCost !== toNumber(existing.costPrice) || nextSale !== toNumber(existing.salePrice);

  const product = await prisma.$transaction(async (tx) => {
    const nextDual =
      input.dualMode === undefined ? existing.dualMode : Boolean(input.dualMode);
    let nextUnitWeight =
      input.unitWeight === undefined
        ? existing.unitWeight != null
          ? toNumber(existing.unitWeight)
          : null
        : input.unitWeight;
    let nextUnitSalePrice =
      input.unitSalePrice === undefined
        ? existing.unitSalePrice != null
          ? toNumber(existing.unitSalePrice)
          : null
        : input.unitSalePrice;

    const dualFieldsTouched =
      input.dualMode !== undefined ||
      input.unitWeight !== undefined ||
      input.unitSalePrice !== undefined;

    // Solo validar dual cuando se tocan esos campos (no al editar nombre/precio/etc.).
    if (dualFieldsTouched) {
      if (!nextDual) {
        const intact = existing.inventoryBalance
          ? toNumber(existing.inventoryBalance.intactUnits)
          : 0;
        if (existing.dualMode && intact > 0) {
          throw new AppError(
            409,
            "HAS_INTACT_UNITS",
            "Abrí o vendé las unidades intactas antes de desactivar el modo dual",
          );
        }
        nextUnitWeight = null;
        nextUnitSalePrice = null;
      } else {
        if (nextUnitWeight == null || nextUnitWeight <= 0) {
          throw new AppError(
            400,
            "UNIT_WEIGHT_REQUIRED",
            "Indicá el peso de una unidad intacta",
          );
        }
        if (nextUnitSalePrice == null || nextUnitSalePrice < 0) {
          throw new AppError(
            400,
            "UNIT_SALE_PRICE_REQUIRED",
            "Indicá el precio por cuarta",
          );
        }
      }
    }

    const updated = await tx.product.update({
      where: { id },
      data: {
        brandId,
        categoryId: input.categoryId === undefined ? undefined : input.categoryId,
        baseUnitId,
        name: input.name?.trim(),
        description:
          input.description === undefined ? undefined : input.description?.trim() || null,
        sku: input.sku === undefined ? undefined : input.sku?.trim() || null,
        barcode: input.barcode === undefined ? undefined : input.barcode?.trim() || null,
        costPrice: input.costPrice === undefined ? undefined : new Prisma.Decimal(input.costPrice),
        salePrice: input.salePrice === undefined ? undefined : new Prisma.Decimal(input.salePrice),
        minStock: input.minStock === undefined ? undefined : new Prisma.Decimal(input.minStock),
        dualMode: dualFieldsTouched ? nextDual : undefined,
        unitWeight: dualFieldsTouched
          ? nextUnitWeight != null
            ? new Prisma.Decimal(nextUnitWeight)
            : null
          : undefined,
        unitSalePrice: dualFieldsTouched
          ? nextUnitSalePrice != null
            ? new Prisma.Decimal(nextUnitSalePrice)
            : null
          : undefined,
        trackExpiry: input.trackExpiry,
        isActive: input.isActive,
        imageUrl: input.imageUrl === undefined ? undefined : input.imageUrl,
      },
      include: productInclude,
    });

    if (input.isActive !== undefined) {
      await tx.sandwichRecipe.updateMany({
        where: { productId: id },
        data: { isActive: Boolean(input.isActive) },
      });
    }

    if (priceChanged) {
      await tx.productPriceHistory.create({
        data: {
          id: randomUUID(),
          productId: id,
          costPrice: new Prisma.Decimal(nextCost),
          salePrice: new Prisma.Decimal(nextSale),
          changedBy: actorId,
          reason: "Actualización de precios",
        },
      });
    }

    return updated;
  });

  await writeAuditLog({
    actorId,
    action: "products.update",
    entityType: "product",
    entityId: product.id,
    summary: `Producto actualizado: ${product.name}`,
    ipAddress,
  });

  return mapProduct(product, includeSensitive);
}
