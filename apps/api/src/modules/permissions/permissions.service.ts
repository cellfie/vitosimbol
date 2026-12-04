import { randomUUID } from "node:crypto";
import type {
  PermissionsOverview,
  PermissionsOverviewUser,
  SetPermissionsInput,
} from "@cabana/shared";
import {
  ADMIN_ONLY_PERMISSIONS,
  EMPLOYEE_DEFAULT_PERMISSIONS,
  ROLE_CODES,
  isPermissionCode,
  normalizeEmployeePermissions,
} from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";

type Meta = { actorId: string; ipAddress?: string | null };

async function getEmployeeRole() {
  const role = await prisma.role.findUnique({ where: { code: ROLE_CODES.EMPLOYEE } });
  if (!role) {
    throw new AppError(500, "ROLE_MISSING", "El rol Empleado no está configurado. Ejecutá el seed.");
  }
  return role;
}

/** Asegura que todas las filas del catálogo existan en BD (por si el seed no corrió). */
async function permissionIdsByCode(): Promise<Map<string, string>> {
  const rows = await prisma.permission.findMany({ select: { id: true, code: true } });
  return new Map(rows.map((r) => [r.code, r.id]));
}

function assertValidCodes(codes: string[]) {
  const unknown = codes.filter((c) => !isPermissionCode(c));
  if (unknown.length > 0) {
    throw new AppError(400, "UNKNOWN_PERMISSION", `Permisos desconocidos: ${unknown.join(", ")}`);
  }
  const reserved = codes.filter((c) => ADMIN_ONLY_PERMISSIONS.includes(c));
  if (reserved.length > 0) {
    throw new AppError(
      400,
      "ADMIN_ONLY_PERMISSION",
      `Estos permisos están reservados a administradores: ${reserved.join(", ")}`,
    );
  }
}

function diff(before: string[], after: string[]) {
  const b = new Set(before);
  const a = new Set(after);
  return {
    added: after.filter((c) => !b.has(c)).sort(),
    removed: before.filter((c) => !a.has(c)).sort(),
  };
}

async function loadTemplate(roleId: string): Promise<string[]> {
  const rows = await prisma.rolePermission.findMany({
    where: { roleId },
    include: { permission: { select: { code: true } } },
  });
  return normalizeEmployeePermissions(rows.map((r) => r.permission.code));
}

export async function getPermissionsOverview(): Promise<PermissionsOverview> {
  const role = await getEmployeeRole();
  const template = await loadTemplate(role.id);

  const users = await prisma.user.findMany({
    include: {
      role: true,
      permissionOverrides: { include: { permission: { select: { code: true } } } },
    },
    orderBy: [{ isActive: "desc" }, { fullName: "asc" }],
  });

  const rows: PermissionsOverviewUser[] = users.map((u) => {
    const granted: string[] = [];
    const revoked: string[] = [];
    const effective = new Set(template);

    if (u.role.code === ROLE_CODES.EMPLOYEE) {
      for (const o of u.permissionOverrides) {
        const code = o.permission.code;
        if (o.granted) {
          granted.push(code);
          effective.add(code);
        } else {
          revoked.push(code);
          effective.delete(code);
        }
      }
    }

    return {
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      roleCode: u.role.code as "ADMIN" | "EMPLOYEE",
      roleName: u.role.name,
      isActive: u.isActive,
      permissions:
        u.role.code === ROLE_CODES.ADMIN ? [] : normalizeEmployeePermissions(effective),
      granted: granted.sort(),
      revoked: revoked.sort(),
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    };
  });

  return {
    roleCode: "EMPLOYEE",
    roleName: role.name,
    template,
    defaults: [...EMPLOYEE_DEFAULT_PERMISSIONS],
    users: rows,
  };
}

async function writeRoleTemplate(roleId: string, codes: string[]) {
  const ids = await permissionIdsByCode();
  const missing = codes.filter((c) => !ids.has(c));
  if (missing.length > 0) {
    throw new AppError(
      500,
      "PERMISSION_NOT_SEEDED",
      `Faltan permisos en la base de datos (${missing.join(", ")}). Ejecutá el seed.`,
    );
  }

  await prisma.$transaction([
    prisma.rolePermission.deleteMany({ where: { roleId } }),
    prisma.rolePermission.createMany({
      data: codes.map((code) => ({ roleId, permissionId: ids.get(code)! })),
    }),
  ]);
}

export async function setEmployeeTemplate(input: SetPermissionsInput, meta: Meta) {
  assertValidCodes(input.permissions);
  const role = await getEmployeeRole();
  const before = await loadTemplate(role.id);
  const after = normalizeEmployeePermissions(input.permissions);

  await writeRoleTemplate(role.id, after);

  const changes = diff(before, after);
  await writeAuditLog({
    actorId: meta.actorId,
    action: "permissions.role_update",
    entityType: "role",
    entityId: role.id,
    summary: `Plantilla del rol Empleado actualizada (+${changes.added.length} / −${changes.removed.length})`,
    metadata: { added: changes.added, removed: changes.removed },
    ipAddress: meta.ipAddress,
  });

  return getPermissionsOverview();
}

export async function resetEmployeeTemplate(meta: Meta) {
  const role = await getEmployeeRole();
  const before = await loadTemplate(role.id);
  const after = normalizeEmployeePermissions(EMPLOYEE_DEFAULT_PERMISSIONS);

  await writeRoleTemplate(role.id, after);

  const changes = diff(before, after);
  await writeAuditLog({
    actorId: meta.actorId,
    action: "permissions.role_reset",
    entityType: "role",
    entityId: role.id,
    summary: "Plantilla del rol Empleado restablecida a los valores de fábrica",
    metadata: { added: changes.added, removed: changes.removed },
    ipAddress: meta.ipAddress,
  });

  return getPermissionsOverview();
}

async function getEditableUser(userId: string, actorId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  });
  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "Usuario no encontrado");
  }
  if (user.role.code === ROLE_CODES.ADMIN) {
    throw new AppError(
      400,
      "ADMIN_PERMISSIONS_LOCKED",
      "Los administradores siempre tienen todos los permisos y no se pueden modificar",
    );
  }
  if (user.id === actorId) {
    throw new AppError(400, "SELF_PERMISSIONS", "No podés modificar tus propios permisos");
  }
  return user;
}

/**
 * Guarda la lista final de permisos del usuario como excepciones respecto de la plantilla:
 * granted=true para lo que suma, granted=false para lo que resta.
 */
export async function setUserPermissions(
  userId: string,
  input: SetPermissionsInput,
  meta: Meta,
) {
  assertValidCodes(input.permissions);
  const user = await getEditableUser(userId, meta.actorId);
  const role = await getEmployeeRole();
  const template = await loadTemplate(role.id);
  const ids = await permissionIdsByCode();

  const desired = normalizeEmployeePermissions(input.permissions);
  const templateSet = new Set(template);
  const desiredSet = new Set(desired);

  const grants = desired.filter((c) => !templateSet.has(c));
  const revokes = template.filter((c) => !desiredSet.has(c));

  const missing = [...grants, ...revokes].filter((c) => !ids.has(c));
  if (missing.length > 0) {
    throw new AppError(
      500,
      "PERMISSION_NOT_SEEDED",
      `Faltan permisos en la base de datos (${missing.join(", ")}). Ejecutá el seed.`,
    );
  }

  const previous = await prisma.userPermissionOverride.findMany({
    where: { userId },
    include: { permission: { select: { code: true } } },
  });
  const previousEffective = new Set(template);
  for (const o of previous) {
    if (o.granted) previousEffective.add(o.permission.code);
    else previousEffective.delete(o.permission.code);
  }

  await prisma.$transaction([
    prisma.userPermissionOverride.deleteMany({ where: { userId } }),
    prisma.userPermissionOverride.createMany({
      data: [
        ...grants.map((code) => ({
          id: randomUUID(),
          userId,
          permissionId: ids.get(code)!,
          granted: true,
        })),
        ...revokes.map((code) => ({
          id: randomUUID(),
          userId,
          permissionId: ids.get(code)!,
          granted: false,
        })),
      ],
    }),
  ]);

  const changes = diff(normalizeEmployeePermissions(previousEffective), desired);
  await writeAuditLog({
    actorId: meta.actorId,
    action: "permissions.user_update",
    entityType: "user",
    entityId: user.id,
    summary: `Permisos de ${user.username} actualizados (+${changes.added.length} / −${changes.removed.length})`,
    metadata: { added: changes.added, removed: changes.removed },
    ipAddress: meta.ipAddress,
  });

  return getPermissionsOverview();
}

export async function resetUserPermissions(userId: string, meta: Meta) {
  const user = await getEditableUser(userId, meta.actorId);
  const { count } = await prisma.userPermissionOverride.deleteMany({ where: { userId } });

  await writeAuditLog({
    actorId: meta.actorId,
    action: "permissions.user_reset",
    entityType: "user",
    entityId: user.id,
    summary: `Permisos de ${user.username} restablecidos a la plantilla del rol (${count} excepciones quitadas)`,
    ipAddress: meta.ipAddress,
  });

  return getPermissionsOverview();
}
