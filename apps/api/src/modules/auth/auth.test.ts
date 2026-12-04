import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const testUsername = `auth_stage2_${Date.now()}`;
const testPassword = "TestPass123!";
let userId = "";

beforeAll(async () => {
  const role = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  if (!role) {
    throw new Error("Rol ADMIN ausente. Ejecutá pnpm db:seed antes de los tests.");
  }

  const user = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: testUsername,
      fullName: "Auth Tester",
      passwordHash: await hashPassword(testPassword),
      roleId: role.id,
      isActive: true,
    },
  });
  userId = user.id;
});

afterAll(async () => {
  if (userId) {
    await prisma.session.deleteMany({ where: { userId } });
    await prisma.loginAttempt.deleteMany({ where: { username: testUsername } });
    await prisma.auditLog.deleteMany({ where: { actorId: userId } });
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

describe("auth flow", () => {
  it("rejects invalid credentials", async () => {
    const res = await request(app).post("/api/auth/login").send({
      username: testUsername,
      password: "wrong-password",
    });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("logs in, returns me, and lists users with CSRF", async () => {
    const agent = request.agent(app);

    const loginRes = await agent.post("/api/auth/login").send({
      username: testUsername,
      password: testPassword,
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.username).toBe(testUsername);
    expect(loginRes.body.data.user.permissions.length).toBeGreaterThan(0);

    const meRes = await agent.get("/api/auth/me");
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.id).toBe(userId);

    const csrf = loginRes.body.data.csrfToken as string;
    const usersRes = await agent.get("/api/users").set("X-CSRF-Token", csrf);
    expect(usersRes.status).toBe(200);
    expect(Array.isArray(usersRes.body.data)).toBe(true);

    const logoutRes = await agent.post("/api/auth/logout").set("X-CSRF-Token", csrf);
    expect(logoutRes.status).toBe(204);

    const meAfter = await agent.get("/api/auth/me");
    expect(meAfter.status).toBe(401);
  });

  it("protects brands without auth", async () => {
    const res = await request(app).get("/api/brands");
    expect(res.status).toBe(401);
  });
});
