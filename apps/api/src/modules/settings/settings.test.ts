import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLE_CODES } from "@cabana/shared";
import { createApp } from "../../app.js";
import { prisma } from "../../config/prisma.js";
import { hashPassword } from "../../utils/crypto.js";

const app = createApp();
const adminUser = `set_admin_${Date.now()}`;
const empUser = `set_emp_${Date.now()}`;
const password = "TestPass123!";
let adminId = "";
let empId = "";

beforeAll(async () => {
  const adminRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  const empRole = await prisma.role.findUnique({ where: { code: ROLE_CODES.EMPLOYEE } });
  if (!adminRole || !empRole) throw new Error("Seeds incompletos");

  const admin = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: adminUser,
      fullName: "Settings Admin",
      passwordHash: await hashPassword(password),
      roleId: adminRole.id,
      isActive: true,
    },
  });
  adminId = admin.id;

  const emp = await prisma.user.create({
    data: {
      id: randomUUID(),
      username: empUser,
      fullName: "Settings Employee",
      passwordHash: await hashPassword(password),
      roleId: empRole.id,
      isActive: true,
    },
  });
  empId = emp.id;
});

afterAll(async () => {
  for (const [id, username] of [
    [adminId, adminUser],
    [empId, empUser],
  ] as const) {
    if (!id) continue;
    await prisma.session.deleteMany({ where: { userId: id } });
    await prisma.loginAttempt.deleteMany({ where: { username } });
    await prisma.auditLog.deleteMany({ where: { actorId: id } });
    await prisma.user.delete({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function login(username: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ username, password });
  expect(res.status).toBe(200);
  return { agent, csrf: res.body.data.csrfToken as string };
}

describe("settings", () => {
  it("admin can load and update business + limits", async () => {
    const { agent, csrf } = await login(adminUser);

    const get = await agent.get("/api/settings");
    expect(get.status).toBe(200);
    expect(get.body.data.business.tradeName).toBeTruthy();
    expect(get.body.data.limits.maxDiscountPercent).toBeGreaterThanOrEqual(0);
    expect(get.body.data.whatsapp.length).toBeGreaterThan(0);
    expect(get.body.data.notifications.length).toBeGreaterThan(0);
    expect(get.body.data.meta.secretsNote).toContain("DATABASE_URL");

    const patchBiz = await agent
      .patch("/api/settings/business")
      .set("x-csrf-token", csrf)
      .send({
        tradeName: "Cabaña El Símbol & Vito",
        city: "Tucumán",
        province: "Tucumán",
        phone: "3815550000",
        whatsapp: "3815550000",
        currency: "ARS",
        timezone: "America/Argentina/Tucuman",
      });
    expect(patchBiz.status).toBe(200);
    expect(patchBiz.body.data.business.phone).toBe("3815550000");

    const limits = get.body.data.limits;
    const patchLimits = await agent
      .patch("/api/settings/limits")
      .set("x-csrf-token", csrf)
      .send({
        ...limits,
        maxDiscountPercent: 15,
        expiryWarningDays: 10,
        loginMaxAttempts: 6,
      });
    expect(patchLimits.status).toBe(200);
    expect(patchLimits.body.data.limits.maxDiscountPercent).toBe(15);
    expect(patchLimits.body.data.limits.expiryWarningDays).toBe(10);
    expect(patchLimits.body.data.limits.loginMaxAttempts).toBe(6);

    // restore defaults used by other suites
    await agent
      .patch("/api/settings/limits")
      .set("x-csrf-token", csrf)
      .send({ ...limits });
  });

  it("admin can preview whatsapp and update ticket template", async () => {
    const { agent, csrf } = await login(adminUser);

    const preview = await agent
      .post("/api/settings/whatsapp/preview")
      .set("x-csrf-token", csrf)
      .send({ body: "Hola {cliente}, total {total}" });
    expect(preview.status).toBe(200);
    expect(preview.body.data.preview).toContain("María");
    expect(preview.body.data.preview).toContain("$");

    const bundle = await agent.get("/api/settings");
    const ticket = bundle.body.data.tickets[0];
    expect(ticket).toBeTruthy();

    const patchTicket = await agent
      .patch(`/api/settings/tickets/${ticket.code}`)
      .set("x-csrf-token", csrf)
      .send({
        name: ticket.name,
        headerText: "Cabaña El Símbol & Vito",
        footerText: "Gracias por su compra",
        customMessage: ticket.customMessage,
        showLogo: false,
        showAddress: true,
        showPhone: true,
        showWhatsapp: true,
        paperWidthMm: 80,
        copies: 1,
        isActive: true,
      });
    expect(patchTicket.status).toBe(200);
    expect(patchTicket.body.data.tickets[0].headerText).toContain("Símbol");
  });

  it("employee without settings:view is blocked", async () => {
    const { agent } = await login(empUser);
    const res = await agent.get("/api/settings");
    expect(res.status).toBe(403);
  });

  it("audit endpoint lists recent logs for admin", async () => {
    const { agent } = await login(adminUser);
    const res = await agent.get("/api/settings/audit?limit=10");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});
