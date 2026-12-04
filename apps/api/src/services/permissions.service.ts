import type { AuthUser } from "@cabana/shared";
import { ALL_PERMISSION_CODES, normalizeEmployeePermissions, ROLE_CODES } from "@cabana/shared";
import { prisma } from "../config/prisma.js";

export async function resolveUserPermissions(userId: string): Promise<string[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      role: {
        include: {
          rolePermissions: {
            include: { permission: true },
          },
        },
      },
      permissionOverrides: {
        include: { permission: true },
      },
    },
  });

  if (!user) {
    return [];
  }

  // El administrador siempre tiene todo el catálogo (no depende de filas en BD).
  if (user.role.code === ROLE_CODES.ADMIN) {
    return [...ALL_PERMISSION_CODES].sort();
  }

  const granted = new Set(user.role.rolePermissions.map((rp) => rp.permission.code));

  for (const override of user.permissionOverrides) {
    if (override.granted) {
      granted.add(override.permission.code);
    } else {
      granted.delete(override.permission.code);
    }
  }

  // Defensa en profundidad: sin permisos reservados a admin, con dependencias resueltas.
  return normalizeEmployeePermissions(granted);
}

export async function toAuthUser(userId: string): Promise<AuthUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  });

  if (!user) {
    return null;
  }

  const permissions = await resolveUserPermissions(user.id);

  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    roleCode: user.role.code as AuthUser["roleCode"],
    roleName: user.role.name,
    permissions,
    isActive: user.isActive,
  };
}

export function hasPermission(user: AuthUser | undefined, permission: string): boolean {
  return Boolean(user?.permissions.includes(permission));
}
