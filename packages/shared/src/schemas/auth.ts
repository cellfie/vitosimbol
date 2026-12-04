import { z } from "zod";

export const usernameSchema = z
  .string()
  .trim()
  .min(3, "Mínimo 3 caracteres")
  .max(32, "Máximo 32 caracteres")
  .regex(/^[a-zA-Z0-9._-]+$/, "Solo letras, números, punto, guión y guión bajo");

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(8, "Mínimo 8 caracteres").max(128),
});

export const createUserSchema = z.object({
  username: usernameSchema,
  fullName: z.string().min(2).max(120),
  password: z.string().min(8).max(128),
  roleCode: z.enum(["ADMIN", "EMPLOYEE"]),
});

export const updateUserSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  roleCode: z.enum(["ADMIN", "EMPLOYEE"]).optional(),
  isActive: z.boolean().optional(),
});

export const resetPasswordSchema = z.object({
  password: z.string().min(8).max(128),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const authUserSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  fullName: z.string(),
  roleCode: z.enum(["ADMIN", "EMPLOYEE"]),
  roleName: z.string(),
  permissions: z.array(z.string()),
  isActive: z.boolean(),
});

export type AuthUser = z.infer<typeof authUserSchema>;
