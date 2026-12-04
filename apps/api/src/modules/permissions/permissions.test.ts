import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ADMIN_ONLY_PERMISSIONS,
  EMPLOYEE_DEFAULT_PERMISSIONS,
  ROLE_CODES,
  normalizeEmployeePermissions,
} from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const stamp = Date.now();
const adminUsername = `perm_admin_${stamp}`;
const employeeUsername = `perm_emp_${stamp}`;
const password = "TestPass123!";

let adminId = "";
let employeeId = "";
let originalTemplate: string[] = [];

async function employeeRoleId() {
  const role = await prisma.role.findUnique({ where: { code: ROLE_CODES.EMPLOYEE } });
  if (!role) throw new Error("Seeds incompletos: falta el rol Empleado");
  return role.id;
}

beforeAll(async () => {
  const adminRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  if (!adminRole) throw new Error("Seeds incompletos: falta el rol Administrador");
  const roleId = await employeeRoleId();

  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUsername,
      fullName: "Permisos Admin",
      passwordHash: await hashPassword(password),
      roleId: adminRole.id,
      isActive: true,
    },
  });
  adminId = admin.id;

  const employee = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: employeeUsername,
      fullName: "Permisos Empleado",
      passwordHash: await hashPassword(password),
      roleId,
      isActive: true,
    },
  });
  employeeId = employee.id;

  const links = await prisma.rolePermission.findMany({
    where: { roleId },
    include: { permission: { select: { code: true } } },
  });
  originalTemplate = links.map((l) => l.permission.code);
});

afterAll(async () => {
  const roleId = await employeeRoleId();
  const allPermissions = await prisma.permission.findMany({ select: { id: true, code: true } });
  await prisma.rolePermission.deleteMany({ where: { roleId } });
  await prisma.rolePermission.createMany({
    data: allPermissions
      .filter((p) => originalTemplate.includes(p.code))
      .map((p) => ({ roleId, permissionId: p.id })),
  });

  for (const userId of [employeeId, adminId].filter(Boolean)) {
    await prisma.userPermissionOverride.deleteMany({ where: { userId } });
    await prisma.session.deleteMany({ where: { userId } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: userId }, { entityId: userId }] } });
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  }
  await prisma.loginAttempt.deleteMany({
    where: { username: { in: [adminUsername, employeeUsername] } },
  });
  await prisma.$disconnect();
});

async function login(username: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ username, password });
  expect(res.status).toBe(200);
  return { agent, csrf: res.body.data.csrfToken as string };
}

describe("normalizeEmployeePermissions (regla compartida)", () => {
  it("quita permisos de administrador y agrega los esenciales", () => {
    const result = normalizeEmployeePermissions(["users:view", "pos:view"]);
    for (const code of ADMIN_ONLY_PERMISSIONS) expect(result).not.toContain(code);
    expect(result).toContain("brands:view");
    expect(result).toContain("pos:view");
  });

  it("quita un permiso cuya dependencia no está activa", () => {
    const result = normalizeEmployeePermissions(["pos:discount", "pos:view"]);
    expect(result).not.toContain("pos:discount");
  });

  it("la plantilla de fábrica es consistente consigo misma", () => {
    const normalized = normalizeEmployeePermissions(EMPLOYEE_DEFAULT_PERMISSIONS);
    expect(normalized.sort()).toEqual([...EMPLOYEE_DEFAULT_PERMISSIONS].sort());
  });
});

describe("permissions module", () => {
  it("el administrador ve la plantilla y su acceso total", async () => {
    const { agent } = await login(adminUsername);
    const res = await agent.get("/api/permissions");
    expect(res.status).toBe(200);
    expect(res.body.data.template).toContain("pos:create");
    const admin = res.body.data.users.find((u: { id: string }) => u.id === adminId);
    expect(admin.roleCode).toBe("ADMIN");
  });

  it("un empleado no puede administrar permisos", async () => {
    const { agent } = await login(employeeUsername);
    const res = await agent.get("/api/permissions");
    expect(res.status).toBe(403);
  });

  it("rechaza permisos reservados a administradores en la plantilla", async () => {
    const { agent, csrf } = await login(adminUsername);
    const res = await agent
      .put("/api/permissions/roles/employee")
      .set("x-csrf-token", csrf)
      .send({ permissions: ["pos:view", "users:view"] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("ADMIN_ONLY_PERMISSION");
  });

  it("rechaza códigos desconocidos", async () => {
    const { agent, csrf } = await login(adminUsername);
    const res = await agent
      .put(`/api/permissions/users/${employeeId}`)
      .set("x-csrf-token", csrf)
      .send({ permissions: ["pos:view", "no:existe"] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("UNKNOWN_PERMISSION");
  });

  it("una excepción por usuario se aplica al instante y se puede restablecer", async () => {
    const employee = await login(employeeUsername);
    const admin = await login(adminUsername);

    const before = await employee.agent.get("/api/auth/me");
    expect(before.body.data.user.permissions).toContain("pos:discount");

    const revoke = await admin.agent
      .put(`/api/permissions/users/${employeeId}`)
      .set("x-csrf-token", admin.csrf)
      .send({
        permissions: (before.body.data.user.permissions as string[]).filter(
          (c) => c !== "pos:discount",
        ),
      });
    expect(revoke.status).toBe(200);
    const revoked = revoke.body.data.users.find((u: { id: string }) => u.id === employeeId);
    expect(revoked.revoked).toContain("pos:discount");

    const after = await employee.agent.get("/api/auth/me");
    expect(after.body.data.user.permissions).not.toContain("pos:discount");
    expect(after.body.data.user.permissions).toContain("pos:create");

    const reset = await admin.agent
      .post(`/api/permissions/users/${employeeId}/reset`)
      .set("x-csrf-token", admin.csrf);
    expect(reset.status).toBe(200);

    const restored = await employee.agent.get("/api/auth/me");
    expect(restored.body.data.user.permissions).toContain("pos:discount");
  });

  it("un permiso sin su dependencia no queda activo (criterio restrictivo)", async () => {
    const admin = await login(adminUsername);
    const res = await admin.agent
      .put(`/api/permissions/users/${employeeId}`)
      .set("x-csrf-token", admin.csrf)
      .send({ permissions: ["reports:sensitive"] });
    expect(res.status).toBe(200);
    const user = res.body.data.users.find((u: { id: string }) => u.id === employeeId);
    expect(user.permissions).not.toContain("reports:sensitive");

    const withDependency = await admin.agent
      .put(`/api/permissions/users/${employeeId}`)
      .set("x-csrf-token", admin.csrf)
      .send({ permissions: ["reports:view", "reports:sensitive"] });
    expect(withDependency.status).toBe(200);
    const granted = withDependency.body.data.users.find(
      (u: { id: string }) => u.id === employeeId,
    );
    expect(granted.permissions).toContain("reports:sensitive");
    expect(granted.permissions).toContain("reports:view");

    await admin.agent
      .post(`/api/permissions/users/${employeeId}/reset`)
      .set("x-csrf-token", admin.csrf);
  });

  it("no permite modificar los permisos de un administrador", async () => {
    const admin = await login(adminUsername);
    const res = await admin.agent
      .put(`/api/permissions/users/${adminId}`)
      .set("x-csrf-token", admin.csrf)
      .send({ permissions: ["pos:view"] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("ADMIN_PERMISSIONS_LOCKED");
  });

  it("no permite desactivarse ni cambiarse el rol a uno mismo", async () => {
    const admin = await login(adminUsername);
    const res = await admin.agent
      .patch(`/api/users/${adminId}`)
      .set("x-csrf-token", admin.csrf)
      .send({ isActive: false });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("SELF_ACCOUNT_LOCKED");
  });
});
