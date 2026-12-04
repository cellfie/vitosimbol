import { z } from "zod";

/** Lista final (efectiva) de permisos de un rol o usuario. */
export const setPermissionsSchema = z.object({
  permissions: z
    .array(z.string().trim().min(3).max(64))
    .max(200, "Demasiados permisos")
    .transform((codes) => [...new Set(codes)]),
});

export type SetPermissionsInput = z.infer<typeof setPermissionsSchema>;

export type PermissionsOverviewUser = {
  id: string;
  username: string;
  fullName: string;
  roleCode: "ADMIN" | "EMPLOYEE";
  roleName: string;
  isActive: boolean;
  /** Permisos efectivos (plantilla del rol + excepciones). */
  permissions: string[];
  /** Permisos concedidos además de la plantilla. */
  granted: string[];
  /** Permisos de la plantilla que se le quitaron. */
  revoked: string[];
  lastLoginAt: string | null;
};

export type PermissionsOverview = {
  roleCode: "EMPLOYEE";
  roleName: string;
  /** Permisos de la plantilla del rol Empleado. */
  template: string[];
  /** Permisos de fábrica del rol Empleado. */
  defaults: string[];
  users: PermissionsOverviewUser[];
};
