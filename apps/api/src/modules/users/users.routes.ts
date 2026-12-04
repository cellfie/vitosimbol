import { Router } from "express";
import { createUserSchema, resetPasswordSchema, updateUserSchema } from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { hasPermission } from "../../services/permissions.service.js";
import { AppError } from "../../utils/errors.js";
import {
  createUser,
  listUsers,
  resetUserPassword,
  updateUser,
} from "./users.service.js";

export const usersRouter = Router();

usersRouter.use(requireAuth);

usersRouter.get("/", requirePermission("users:view"), async (_req, res, next) => {
  try {
    const users = await listUsers();
    res.json({ data: users });
  } catch (error) {
    next(error);
  }
});

usersRouter.post("/", requirePermission("users:create"), async (req, res, next) => {
  try {
    const input = createUserSchema.parse(req.body);
    const user = await createUser(input, req.authUser!.id, req.ip);
    res.status(201).json({ data: user });
  } catch (error) {
    next(error);
  }
});

usersRouter.patch("/:id", requirePermission("users:edit"), async (req, res, next) => {
  try {
    const input = updateUserSchema.parse(req.body);
    if (input.roleCode !== undefined && !hasPermission(req.authUser, "users:authorize")) {
      throw new AppError(403, "FORBIDDEN", "No tenés permiso para cambiar roles");
    }
    if (String(req.params.id) === req.authUser!.id) {
      if (input.isActive === false || input.roleCode !== undefined) {
        throw new AppError(
          400,
          "SELF_ACCOUNT_LOCKED",
          "No podés desactivar tu propia cuenta ni cambiar tu propio rol",
        );
      }
    }
    const user = await updateUser(String(req.params.id), input, req.authUser!.id, req.ip);
    res.json({ data: user });
  } catch (error) {
    next(error);
  }
});

usersRouter.post(
  "/:id/reset-password",
  requirePermission("users:edit"),
  async (req, res, next) => {
    try {
      const input = resetPasswordSchema.parse(req.body);
      await resetUserPassword(String(req.params.id), input, req.authUser!.id, req.ip);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  },
);
