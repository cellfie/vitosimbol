import { Router } from "express";
import rateLimit from "express-rate-limit";
import { loginSchema } from "@cabana/shared";
import { requireAuth } from "../../middlewares/auth.js";
import { clearAuthCookies, setCsrfCookie, setSessionCookie } from "../../utils/cookies.js";
import { login, logout } from "./auth.service.js";

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: "RATE_LIMITED",
      message: "Demasiadas solicitudes de login. Intentá más tarde.",
    },
  },
});

authRouter.post("/login", loginLimiter, async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const result = await login(input, {
      ipAddress: req.ip,
      userAgent: req.get("user-agent"),
    });

    setSessionCookie(res, result.sessionToken, result.sessionTtlMs);
    setCsrfCookie(res, result.csrfToken, result.sessionTtlMs);

    res.json({
      data: {
        user: result.user,
        csrfToken: result.csrfToken,
      },
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/logout", requireAuth, async (req, res, next) => {
  try {
    await logout(req.sessionId, { ipAddress: req.ip, userAgent: req.get("user-agent") });
    clearAuthCookies(res);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({
    data: {
      user: req.authUser,
      csrfToken: req.csrfToken,
    },
  });
});
