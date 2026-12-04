import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { CreateUserInput, ResetPasswordInput, UpdateUserInput } from "@cabana/shared";
import { ROLE_CODES } from "@cabana/shared";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { AppError } from "../../utils/errors.js";
import { hashPassword } from "../../utils/crypto.js";

async function getRoleIdByCode(code: string) {
  const role = await prisma.role.findUnique({ where: { code } });
  if (!role) {
    throw new AppError(500, "ROLE_MISSING", `Rol ${code} no configurado`);
  }
  return role.id;
}

async function countActiveAdmins(excludeUserId?: string) {
  return prisma.user.count({
    where: {
      isActive: true,
      role: { code: ROLE_CODES.ADMIN },
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
  });
}

export async function listUsers() {
  const users = await prisma.user.findMany({
    include: { role: true },
    orderBy: [{ isActive: "desc" }, { fullName: "asc" }],
  });

  return users.map((u) => ({
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    roleCode: u.role.code,
    roleName: u.role.name,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  }));
}

export async function createUser(
  input: CreateUserInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const username = input.username.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { username } });
  if (existing) {
    throw new AppError(409, "USERNAME_EXISTS", "Ya existe un usuario con ese nombre");
  }

  const roleId = await getRoleIdByCode(input.roleCode);
  const passwordHash = await hashPassword(input.password);

  const user = await prisma.user.create({
    data: {
      id: randomUUID(),
      username,
      fullName: input.fullName.trim(),
      passwordHash,
      roleId,
      isActive: true,
    },
    include: { role: true },
  });

  await writeAuditLog({
    actorId,
    action: "users.create",
    entityType: "user",
    entityId: user.id,
    summary: `Usuario creado: ${user.username}`,
    metadata: { roleCode: user.role.code },
    ipAddress,
  });

  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    roleCode: user.role.code,
    roleName: user.role.name,
    isActive: user.isActive,
  };
}

export async function updateUser(
  userId: string,
  input: UpdateUserInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  });
  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "Usuario no encontrado");
  }

  if (input.isActive === false && user.role.code === ROLE_CODES.ADMIN) {
    const remaining = await countActiveAdmins(user.id);
    if (remaining < 1) {
      throw new AppError(
        400,
        "LAST_ADMIN",
        "No se puede desactivar el último administrador activo",
      );
    }
  }

  if (input.roleCode && input.roleCode !== ROLE_CODES.ADMIN && user.role.code === ROLE_CODES.ADMIN) {
    const remaining = await countActiveAdmins(user.id);
    if (remaining < 1) {
      throw new AppError(
        400,
        "LAST_ADMIN",
        "No se puede quitar el rol admin del último administrador activo",
      );
    }
  }

  const roleChanged = Boolean(input.roleCode) && input.roleCode !== user.role.code;
  if (roleChanged && userId === actorId) {
    throw new AppError(400, "SELF_ROLE_CHANGE", "No podés cambiar tu propio rol");
  }
  const roleId = roleChanged && input.roleCode ? await getRoleIdByCode(input.roleCode) : undefined;

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      fullName: input.fullName?.trim(),
      isActive: input.isActive,
      roleId,
    },
    include: { role: true },
  });

  if (roleChanged) {
    // Las excepciones de permisos pertenecían al rol anterior: se descartan.
    await prisma.userPermissionOverride.deleteMany({ where: { userId } });
  }

  if (input.isActive === false) {
    await prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  await writeAuditLog({
    actorId,
    action: "users.update",
    entityType: "user",
    entityId: updated.id,
    summary: `Usuario actualizado: ${updated.username}`,
    metadata: input as Prisma.InputJsonValue,
    ipAddress,
  });

  return {
    id: updated.id,
    username: updated.username,
    fullName: updated.fullName,
    roleCode: updated.role.code,
    roleName: updated.role.name,
    isActive: updated.isActive,
  };
}

export async function resetUserPassword(
  userId: string,
  input: ResetPasswordInput,
  actorId: string,
  ipAddress?: string | null,
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "Usuario no encontrado");
  }

  const passwordHash = await hashPassword(input.password);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    }),
    prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  await writeAuditLog({
    actorId,
    action: "users.reset_password",
    entityType: "user",
    entityId: userId,
    summary: `Contraseña restablecida para ${user.username}`,
    ipAddress,
  });
}
