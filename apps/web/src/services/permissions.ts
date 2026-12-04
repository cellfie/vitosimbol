import type { PermissionsOverview, SetPermissionsInput } from "@cabana/shared";
import { apiGet, apiPost, apiPut } from "./api";

export type { PermissionsOverview, PermissionsOverviewUser } from "@cabana/shared";

export function getPermissionsOverview() {
  return apiGet<{ data: PermissionsOverview }>("/permissions");
}

export function saveEmployeeTemplate(input: SetPermissionsInput) {
  return apiPut<{ data: PermissionsOverview }>("/permissions/roles/employee", input);
}

export function resetEmployeeTemplate() {
  return apiPost<{ data: PermissionsOverview }>("/permissions/roles/employee/reset");
}

export function saveUserPermissions(userId: string, input: SetPermissionsInput) {
  return apiPut<{ data: PermissionsOverview }>(`/permissions/users/${userId}`, input);
}

export function resetUserPermissions(userId: string) {
  return apiPost<{ data: PermissionsOverview }>(`/permissions/users/${userId}/reset`);
}
