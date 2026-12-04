import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { PrismaClient } from "@prisma/client";
import {
  ADMIN_ONLY_PERMISSIONS,
  ESSENTIAL_PERMISSIONS,
  BRANDS,
  DEFAULT_UNITS,
  LEGACY_UNIT_CODES,
  EMPLOYEE_DEFAULT_PERMISSIONS,
  PAYMENT_METHOD_CODES,
  PAYMENT_METHOD_LABELS,
  PERMISSION_CATALOG,
  ROLE_CODES,
  usernameSchema,
} from "@cabana/shared";
import { hashPassword } from "../src/utils/crypto.js";

// Las variables reales del proceso (Railway, CI) tienen prioridad sobre los archivos .env.
loadDotenv({ path: resolve(process.cwd(), ".env") });
loadDotenv({ path: resolve(process.cwd(), "../../.env") });

const prisma = new PrismaClient();

async function upsertBrands() {
  for (const brand of BRANDS) {
    const existing = await prisma.brand.findUnique({ where: { code: brand.code } });
    if (existing) {
      await prisma.brand.update({
        where: { code: brand.code },
        data: {
          name: brand.name,
          tagline: brand.tagline,
          isActive: true,
        },
      });
    } else {
      await prisma.brand.create({
        data: {
          id: randomUUID(),
          code: brand.code,
          name: brand.name,
          tagline: brand.tagline,
          isActive: true,
        },
      });
    }
  }
}

async function upsertRolesAndPermissions() {
  const adminRole =
    (await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } })) ??
    (await prisma.role.create({
      data: {
        id: randomUUID(),
        code: ROLE_CODES.ADMIN,
        name: "Administrador",
        description: "Acceso completo al sistema",
        isSystem: true,
      },
    }));

  const existingEmployeeRole = await prisma.role.findUnique({
    where: { code: ROLE_CODES.EMPLOYEE },
  });
  const employeeRole =
    existingEmployeeRole ??
    (await prisma.role.create({
      data: {
        id: randomUUID(),
        code: ROLE_CODES.EMPLOYEE,
        name: "Empleado",
        description: "Operación diaria (venta y consulta)",
        isSystem: true,
      },
    }));
  const employeeRoleIsNew = !existingEmployeeRole;
  /** Permisos que no existían en la BD antes de este seed. */
  const newlyCreatedCodes = new Set<string>();

  for (const permission of PERMISSION_CATALOG) {
    const existing = await prisma.permission.findUnique({ where: { code: permission.code } });
    if (!existing) newlyCreatedCodes.add(permission.code);
    if (existing) {
      await prisma.permission.update({
        where: { code: permission.code },
        data: {
          module: permission.module,
          action: permission.action,
          description: permission.description,
        },
      });
    } else {
      await prisma.permission.create({
        data: {
          id: randomUUID(),
          code: permission.code,
          module: permission.module,
          action: permission.action,
          description: permission.description,
        },
      });
    }
  }

  const catalogCodes = new Set(PERMISSION_CATALOG.map((p) => p.code));
  const obsolete = await prisma.permission.findMany({
    where: { code: { notIn: [...catalogCodes] } },
    select: { id: true },
  });
  if (obsolete.length > 0) {
    const obsoleteIds = obsolete.map((p) => p.id);
    await prisma.rolePermission.deleteMany({
      where: { permissionId: { in: obsoleteIds } },
    });
    await prisma.permission.deleteMany({ where: { id: { in: obsoleteIds } } });
  }

  const allPermissions = await prisma.permission.findMany();

  for (const permission of allPermissions) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: adminRole.id,
          permissionId: permission.id,
        },
      },
      create: {
        roleId: adminRole.id,
        permissionId: permission.id,
      },
      update: {},
    });
  }

  // La plantilla del rol Empleado es editable desde Configuración → Permisos, por eso el
  // seed NO la pisa en cada deploy: solo la inicializa (rol nuevo) o suma los permisos
  // nuevos del catálogo que traen valor por defecto. Los esenciales siempre se aseguran
  // y los reservados a administradores nunca pueden quedar en el rol Empleado.
  const defaultCodes = new Set<string>(EMPLOYEE_DEFAULT_PERMISSIONS);
  const essentialCodes = new Set<string>(ESSENTIAL_PERMISSIONS);
  const adminOnlyCodes = new Set<string>(ADMIN_ONLY_PERMISSIONS);

  for (const permission of allPermissions) {
    const key = {
      roleId_permissionId: {
        roleId: employeeRole.id,
        permissionId: permission.id,
      },
    };

    if (adminOnlyCodes.has(permission.code)) {
      await prisma.rolePermission.deleteMany({
        where: { roleId: employeeRole.id, permissionId: permission.id },
      });
      continue;
    }

    const shouldAdd =
      essentialCodes.has(permission.code) ||
      (defaultCodes.has(permission.code) &&
        (employeeRoleIsNew || newlyCreatedCodes.has(permission.code)));

    if (shouldAdd) {
      await prisma.rolePermission.upsert({
        where: key,
        create: {
          roleId: employeeRole.id,
          permissionId: permission.id,
        },
        update: {},
      });
    }
  }
}

async function upsertUnits() {
  for (const unit of DEFAULT_UNITS) {
    const existing = await prisma.unit.findUnique({ where: { code: unit.code } });
    if (existing) {
      await prisma.unit.update({
        where: { code: unit.code },
        data: {
          name: unit.name,
          symbol: unit.symbol,
          allowsDecimal: unit.allowsDecimal,
          sortOrder: unit.sortOrder,
          isActive: true,
        },
      });
    } else {
      await prisma.unit.create({
        data: {
          id: randomUUID(),
          code: unit.code,
          name: unit.name,
          symbol: unit.symbol,
          allowsDecimal: unit.allowsDecimal,
          sortOrder: unit.sortOrder,
          isActive: true,
        },
      });
    }
  }

  // Gramo (y otras legacy): preferimos kg/L con decimales (0,400 kg = 400 g).
  if (LEGACY_UNIT_CODES.length > 0) {
    await prisma.unit.updateMany({
      where: { code: { in: [...LEGACY_UNIT_CODES] } },
      data: { isActive: false },
    });
  }
}

async function upsertBaseCategories() {
  const brands = await prisma.brand.findMany();
  const byCode = Object.fromEntries(brands.map((b) => [b.code, b]));

  const base: Array<{ brandCode: string; name: string; slug: string; sortOrder: number }> = [
    { brandCode: "SIMBOL", name: "Fiambres", slug: "fiambres", sortOrder: 1 },
    { brandCode: "SIMBOL", name: "Quesos", slug: "quesos", sortOrder: 2 },
    { brandCode: "SIMBOL", name: "Sándwiches", slug: "sandwiches", sortOrder: 3 },
    { brandCode: "SIMBOL", name: "Bebidas", slug: "bebidas", sortOrder: 4 },
    { brandCode: "SIMBOL", name: "Almacén", slug: "almacen", sortOrder: 5 },
    { brandCode: "VITO", name: "Frutos secos", slug: "frutos-secos", sortOrder: 1 },
    { brandCode: "VITO", name: "Granola", slug: "granola", sortOrder: 2 },
    { brandCode: "VITO", name: "Maní", slug: "mani", sortOrder: 3 },
    { brandCode: "VITO", name: "Forrajería", slug: "forrajeria", sortOrder: 4 },
  ];

  for (const item of base) {
    const brand = byCode[item.brandCode];
    if (!brand) continue;
    const existing = await prisma.category.findUnique({
      where: { brandId_slug: { brandId: brand.id, slug: item.slug } },
    });
    if (existing) {
      await prisma.category.update({
        where: { id: existing.id },
        data: { name: item.name, sortOrder: item.sortOrder, isActive: true },
      });
    } else {
      await prisma.category.create({
        data: {
          id: randomUUID(),
          brandId: brand.id,
          name: item.name,
          slug: item.slug,
          sortOrder: item.sortOrder,
          isActive: true,
        },
      });
    }
  }
}

async function upsertPaymentMethodsAndRegister() {
  const methods: Array<{
    code: (typeof PAYMENT_METHOD_CODES)[number];
    isCash: boolean;
    requiresConfirmation: boolean;
    sortOrder: number;
  }> = [
    { code: "CASH", isCash: true, requiresConfirmation: false, sortOrder: 1 },
    { code: "TRANSFER", isCash: false, requiresConfirmation: false, sortOrder: 2 },
    { code: "MERCADOPAGO", isCash: false, requiresConfirmation: false, sortOrder: 3 },
    { code: "DEBIT", isCash: false, requiresConfirmation: false, sortOrder: 4 },
    { code: "CREDIT", isCash: false, requiresConfirmation: false, sortOrder: 5 },
    { code: "ACCOUNT", isCash: false, requiresConfirmation: false, sortOrder: 6 },
  ];

  for (const method of methods) {
    const existing = await prisma.paymentMethod.findUnique({ where: { code: method.code } });
    if (existing) {
      await prisma.paymentMethod.update({
        where: { code: method.code },
        data: {
          name: PAYMENT_METHOD_LABELS[method.code],
          isCash: method.isCash,
          requiresConfirmation: method.requiresConfirmation,
          sortOrder: method.sortOrder,
          isActive: true,
        },
      });
    } else {
      await prisma.paymentMethod.create({
        data: {
          id: randomUUID(),
          code: method.code,
          name: PAYMENT_METHOD_LABELS[method.code],
          isCash: method.isCash,
          requiresConfirmation: method.requiresConfirmation,
          sortOrder: method.sortOrder,
          isActive: true,
        },
      });
    }
  }

  const register = await prisma.cashRegister.findUnique({ where: { code: "MAIN" } });
  if (!register) {
    await prisma.cashRegister.create({
      data: {
        id: randomUUID(),
        code: "MAIN",
        name: "Caja principal",
        isActive: true,
      },
    });
  }
}

async function upsertSettingsDefaults() {
  const { ensureSettingsDefaults } = await import("../src/modules/settings/settings.service.js");
  await ensureSettingsDefaults();
}

/**
 * Crea el primer administrador solo si todavía no existe ninguno. Se configura con
 * ADMIN_NAME, ADMIN_USERNAME y ADMIN_PASSWORD. Nunca cambia la contraseña de un admin
 * existente, así que es seguro dejarlo en cada deploy (y se pueden borrar esas variables
 * después de la primera puesta en marcha).
 */
async function ensureFirstAdmin() {
  const adminRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  if (!adminRole) throw new Error("Rol ADMIN no encontrado tras sembrar roles.");

  const adminCount = await prisma.user.count({ where: { roleId: adminRole.id } });
  if (adminCount > 0) return;

  const username = process.env.ADMIN_USERNAME?.trim().toLowerCase() ?? "";
  const password = process.env.ADMIN_PASSWORD?.trim() ?? "";
  const fullName = process.env.ADMIN_NAME?.trim() ?? "";

  if (!username || !password || !fullName) {
    console.warn(
      "Sin administradores: definí ADMIN_NAME, ADMIN_USERNAME y ADMIN_PASSWORD y volvé a desplegar, o ejecutá pnpm create-admin.",
    );
    return;
  }
  if (!usernameSchema.safeParse(username).success || password.length < 8) {
    throw new Error(
      "ADMIN_USERNAME debe tener 3-32 caracteres sin espacios y ADMIN_PASSWORD al menos 8.",
    );
  }

  await prisma.user.create({
    data: {
      id: randomUUID(),
      username,
      fullName,
      passwordHash: await hashPassword(password),
      roleId: adminRole.id,
      isActive: true,
    },
  });
  console.info(`Administrador inicial creado: ${username}`);
}

async function upsertMeta() {
  const key = "schema_stage";
  const value = "15-pwa";
  const existing = await prisma.systemMeta.findUnique({ where: { key } });
  if (existing) {
    await prisma.systemMeta.update({ where: { key }, data: { value } });
  } else {
    await prisma.systemMeta.create({
      data: { id: randomUUID(), key, value },
    });
  }
}

async function main() {
  await upsertBrands();
  await upsertRolesAndPermissions();
  await upsertUnits();
  await upsertBaseCategories();
  await upsertPaymentMethodsAndRegister();
  await upsertSettingsDefaults();
  await upsertMeta();
  await ensureFirstAdmin();
  console.info(
    "Seed completado (marcas, roles, permisos, unidades, categorías, medios de pago, caja, settings).",
  );
  console.info("No se cargan productos comerciales ficticios.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
