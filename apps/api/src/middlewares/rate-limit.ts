import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";

function createLimiter(options: { windowMs: number; max: number; message: string }) {
  return rateLimit({
    windowMs: options.windowMs,
    max: options.max,
    standardHeaders: true,
    legacyHeaders: false,
    // En tests se hacen muchas llamadas seguidas desde la misma IP.
    skip: () => env.NODE_ENV === "test",
    message: { error: { code: "RATE_LIMITED", message: options.message } },
  });
}

/** Descargas de reportes: costosas para la base de datos. */
export const exportLimiter = createLimiter({
  windowMs: 60_000,
  max: 20,
  message: "Demasiadas exportaciones seguidas. Esperá un minuto.",
});

/** Registro de ventas: holgado para un local con varios puestos tras la misma IP. */
export const salesWriteLimiter = createLimiter({
  windowMs: 60_000,
  max: 240,
  message: "Demasiadas operaciones seguidas. Esperá un momento.",
});
