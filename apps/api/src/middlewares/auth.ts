import type { NextFunction, Request, Response } from "express";
import { loadSessionByToken } from "../modules/auth/auth.service.js";
import { hasPermission } from "../services/permissions.service.js";
import { AppError } from "../utils/errors.js";
import { CSRF_COOKIE, SESSION_COOKIE } from "../utils/cookies.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export async function attachSession(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = await loadSessionByToken(token);
    if (session) {
      req.authUser = session.user;
      req.sessionId = session.sessionId;
      req.csrfToken = session.csrfToken;
    }
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.authUser) {
    next(new AppError(401, "UNAUTHENTICATED", "Debés iniciar sesión"));
    return;
  }
  next();
}

export function requirePermission(...permissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.authUser) {
      next(new AppError(401, "UNAUTHENTICATED", "Debés iniciar sesión"));
      return;
    }

    const ok = permissions.every((p) => hasPermission(req.authUser, p));
    if (!ok) {
      next(new AppError(403, "FORBIDDEN", "No tenés permisos para esta acción"));
      return;
    }
    next();
  };
}

export function requireCsrf(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  if (!req.authUser) {
    next();
    return;
  }

  const headerToken = req.header("x-csrf-token");
  const cookieToken = req.cookies?.[CSRF_COOKIE] as string | undefined;

  if (!headerToken || !cookieToken || !req.csrfToken) {
    next(new AppError(403, "CSRF_INVALID", "Token CSRF inválido o ausente"));
    return;
  }

  if (headerToken !== cookieToken || headerToken !== req.csrfToken) {
    next(new AppError(403, "CSRF_INVALID", "Token CSRF inválido"));
    return;
  }

  next();
}
