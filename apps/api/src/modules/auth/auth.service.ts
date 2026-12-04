import { randomUUID } from "node:crypto";
import type { AuthUser, LoginInput } from "@cabana/shared";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { writeAuditLog } from "../../services/audit.service.js";
import { toAuthUser } from "../../services/permissions.service.js";
import { AppError } from "../../utils/errors.js";
import {
  createCsrfToken,
  createSessionToken,
  hashToken,
  verifyPassword,
} from "../../utils/crypto.js";
import { getOperationalLimits } from "../settings/settings.service.js";

type RequestMeta = {
  ipAddress?: string | null;
  userAgent?: string | null;
};

async function recordAttempt(
  username: string,
  success: boolean,
  meta: RequestMeta,
  failureReason?: string,
) {
  await prisma.loginAttempt.create({
    data: {
      id: randomUUID(),
      username: username.toLowerCase(),
      ipAddress: meta.ipAddress ?? null,
      success,
      failureReason: failureReason ?? null,
    },
  });
}

async function getSecurityLimits() {
  try {
    const limits = await getOperationalLimits();
    return {
      maxAttempts: limits.loginMaxAttempts || env.LOGIN_MAX_ATTEMPTS,
      windowMinutes: limits.loginWindowMinutes || env.LOGIN_WINDOW_MINUTES,
      sessionTtlHours: limits.sessionTtlHours || env.SESSION_TTL_HOURS,
    };
  } catch {
    return {
      maxAttempts: env.LOGIN_MAX_ATTEMPTS,
      windowMinutes: env.LOGIN_WINDOW_MINUTES,
      sessionTtlHours: env.SESSION_TTL_HOURS,
    };
  }
}

async function assertNotLocked(username: string) {
  const security = await getSecurityLimits();
  const since = new Date(Date.now() - security.windowMinutes * 60 * 1000);
  const failures = await prisma.loginAttempt.count({
    where: {
      username: username.toLowerCase(),
      success: false,
      createdAt: { gte: since },
    },
  });

  if (failures >= security.maxAttempts) {
    throw new AppError(
      429,
      "LOGIN_LOCKED",
      `Demasiados intentos fallidos. Probá de nuevo en ${security.windowMinutes} minutos.`,
    );
  }
}

export async function login(
  input: LoginInput,
  meta: RequestMeta,
): Promise<{ user: AuthUser; sessionToken: string; csrfToken: string; sessionTtlMs: number }> {
  const username = input.username.trim().toLowerCase();
  await assertNotLocked(username);

  const user = await prisma.user.findUnique({
    where: { username },
    include: { role: true },
  });

  if (!user || !user.isActive) {
    await recordAttempt(username, false, meta, "invalid_credentials");
    throw new AppError(401, "INVALID_CREDENTIALS", "Usuario o contraseña incorrectos");
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    await recordAttempt(username, false, meta, "invalid_credentials");
    throw new AppError(401, "INVALID_CREDENTIALS", "Usuario o contraseña incorrectos");
  }

  const security = await getSecurityLimits();
  const sessionToken = createSessionToken();
  const csrfToken = createCsrfToken();
  const expiresAt = new Date(Date.now() + security.sessionTtlHours * 60 * 60 * 1000);

  await prisma.$transaction([
    prisma.session.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        tokenHash: hashToken(sessionToken),
        csrfToken,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        expiresAt,
      },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    }),
  ]);

  await recordAttempt(username, true, meta);
  await writeAuditLog({
    actorId: user.id,
    action: "auth.login",
    entityType: "user",
    entityId: user.id,
    summary: `Inicio de sesión de ${user.username}`,
    ipAddress: meta.ipAddress,
  });

  const authUser = await toAuthUser(user.id);
  if (!authUser) {
    throw new AppError(500, "AUTH_USER_MISSING", "No se pudo cargar el usuario autenticado");
  }

  return {
    user: authUser,
    sessionToken,
    csrfToken,
    sessionTtlMs: security.sessionTtlHours * 60 * 60 * 1000,
  };
}

export async function logout(sessionId: string | undefined, meta: RequestMeta) {
  if (!sessionId) {
    return;
  }

  const session = await prisma.session.findUnique({ where: { id: sessionId } });
  if (!session || session.revokedAt) {
    return;
  }

  await prisma.session.update({
    where: { id: sessionId },
    data: { revokedAt: new Date() },
  });

  await writeAuditLog({
    actorId: session.userId,
    action: "auth.logout",
    entityType: "session",
    entityId: session.id,
    summary: "Cierre de sesión",
    ipAddress: meta.ipAddress,
  });
}

export async function loadSessionByToken(token: string | undefined) {
  if (!token) {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
  });

  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    return null;
  }

  const authUser = await toAuthUser(session.userId);
  if (!authUser || !authUser.isActive) {
    return null;
  }

  await prisma.session.update({
    where: { id: session.id },
    data: { lastSeenAt: new Date() },
  });

  return {
    sessionId: session.id,
    csrfToken: session.csrfToken,
    user: authUser,
  };
}
