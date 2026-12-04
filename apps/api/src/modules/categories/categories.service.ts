import { randomUUID } from "node:crypto";
import type { CreateCategoryInput, UpdateCategoryInput } from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { slugify } from "../catalog/catalog.utils.js";

function serializeCategory(
  category: {
    id: string;
    brandId: string;
    parentId: string | null;
    name: string;
    slug: string;
    isActive: boolean;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
    brand: { id: string; code: string; name: string };
    parent: { id: string; name: string } | null;
    _count: { products: number };
  },
) {
  return {
    id: category.id,
    brandId: category.brandId,
    parentId: category.parentId,
    name: category.name,
    slug: category.slug,
    isActive: category.isActive,
    sortOrder: category.sortOrder,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
    brand: category.brand,
    parent: category.parent,
    productCount: category._count.products,
  };
}

const categoryInclude = {
  brand: { select: { id: true, code: true, name: true } },
  parent: { select: { id: true, name: true } },
  _count: { select: { products: true } },
} as const;

export async function listCategories(brandId?: string) {
  const rows = await prisma.category.findMany({
    where: brandId ? { brandId } : undefined,
    include: categoryInclude,
    orderBy: [{ brandId: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  return rows.map(serializeCategory);
}

export async function createCategory(
  input: CreateCategoryInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const brand = await prisma.brand.findUnique({ where: { id: input.brandId } });
  if (!brand) {
    throw new AppError(400, "BRAND_NOT_FOUND", "Marca no encontrada");
  }

  const baseSlug = slugify(input.name) || "categoria";
  let slug = baseSlug;
  let attempt = 1;
  while (await prisma.category.findUnique({ where: { brandId_slug: { brandId: input.brandId, slug } } })) {
    attempt += 1;
    slug = `${baseSlug}-${attempt}`;
  }

  const category = await prisma.category.create({
    data: {
      id: randomUUID(),
      brandId: input.brandId,
      parentId: null,
      name: input.name.trim(),
      slug,
      isActive: input.isActive ?? true,
      sortOrder: input.sortOrder ?? 0,
    },
    include: categoryInclude,
  });

  await writeAuditLog({
    actorId,
    action: "categories.create",
    entityType: "category",
    entityId: category.id,
    summary: `Categoría creada: ${category.name}`,
    ipAddress,
  });

  return serializeCategory(category);
}

export async function updateCategory(
  id: string,
  input: UpdateCategoryInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "Categoría no encontrada");
  }

  let slug = existing.slug;
  if (input.name && input.name.trim() !== existing.name) {
    const baseSlug = slugify(input.name) || "categoria";
    slug = baseSlug;
    let attempt = 1;
    while (
      await prisma.category.findFirst({
        where: {
          brandId: existing.brandId,
          slug,
          NOT: { id },
        },
      })
    ) {
      attempt += 1;
      slug = `${baseSlug}-${attempt}`;
    }
  }

  const category = await prisma.category.update({
    where: { id },
    data: {
      name: input.name?.trim(),
      isActive: input.isActive,
      sortOrder: input.sortOrder,
      slug,
    },
    include: categoryInclude,
  });

  await writeAuditLog({
    actorId,
    action: "categories.update",
    entityType: "category",
    entityId: category.id,
    summary: `Categoría actualizada: ${category.name}`,
    ipAddress,
  });

  return serializeCategory(category);
}
