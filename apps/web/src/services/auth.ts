import type { AuthUser, CreateUserInput, LoginInput } from "@cabana/shared";
import { apiGet, apiPatch, apiPost, setCsrfToken } from "./api";

export async function login(input: LoginInput) {
  const res = await apiPost<{ data: { user: AuthUser; csrfToken: string } }>(
    "/auth/login",
    input,
    false,
  );
  setCsrfToken(res.data.csrfToken);
  return res;
}

export async function logout() {
  try {
    await apiPost<void>("/auth/logout");
  } finally {
    setCsrfToken(undefined);
  }
}

export async function getMe() {
  const res = await apiGet<{ data: { user: AuthUser; csrfToken?: string } }>("/auth/me");
  setCsrfToken(res.data.csrfToken);
  return res;
}

export type UserListItem = {
  id: string;
  username: string;
  fullName: string;
  roleCode: string;
  roleName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

export function listUsers() {
  return apiGet<{ data: UserListItem[] }>("/users");
}

export function createUser(input: CreateUserInput) {
  return apiPost<{ data: UserListItem }>("/users", input);
}

export function updateUser(
  id: string,
  input: { fullName?: string; roleCode?: "ADMIN" | "EMPLOYEE"; isActive?: boolean },
) {
  return apiPatch<{ data: UserListItem }>(`/users/${id}`, input);
}

export function resetUserPassword(id: string, password: string) {
  return apiPost<void>(`/users/${id}/reset-password`, { password });
}
