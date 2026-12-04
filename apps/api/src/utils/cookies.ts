import type { CookieOptions, Response } from "express";
import { env } from "../config/env.js";

export const SESSION_COOKIE = "cabana.sid";
export const CSRF_COOKIE = "cabana.csrf";

const isProd = env.NODE_ENV === "production";

/**
 * Flags compartidos por set/clear. Web y API deben estar en el mismo sitio
 * (mismo dominio registrable), por eso `SameSite=Strict` es válido en producción.
 */
function sharedCookieOptions(): CookieOptions {
  return {
    secure: isProd,
    sameSite: isProd ? "strict" : "lax",
    path: "/",
  };
}

function baseCookieOptions(maxAgeMs: number): CookieOptions {
  return {
    ...sharedCookieOptions(),
    httpOnly: true,
    maxAge: maxAgeMs,
  };
}

export function setSessionCookie(res: Response, token: string, maxAgeMs: number) {
  res.cookie(SESSION_COOKIE, token, baseCookieOptions(maxAgeMs));
}

export function setCsrfCookie(res: Response, csrfToken: string, maxAgeMs: number) {
  res.cookie(CSRF_COOKIE, csrfToken, {
    ...baseCookieOptions(maxAgeMs),
    httpOnly: false,
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(SESSION_COOKIE, { ...sharedCookieOptions(), httpOnly: true });
  res.clearCookie(CSRF_COOKIE, { ...sharedCookieOptions(), httpOnly: false });
}
