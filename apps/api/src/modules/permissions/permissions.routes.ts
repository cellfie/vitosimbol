import { Router } from "express";
import { setPermissionsSchema } from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import {
  getPermissionsOverview,
  resetEmployeeTemplate,
  resetUserPermissions,
  setEmployeeTemplate,
  setUserPermissions,
} from "./permissions.service.js";

export const permissionsRouter = Router();

permissionsRouter.use(requireAuth, requirePermission("users:authorize"));

permissionsRouter.get("/", async (_req, res, next) => {
  try {
    res.json({ data: await getPermissionsOverview() });
  } catch (error) {
    next(error);
  }
});

permissionsRouter.put("/roles/employee", async (req, res, next) => {
  try {
    const input = setPermissionsSchema.parse(req.body);
    const data = await setEmployeeTemplate(input, {
      actorId: req.authUser!.id,
      ipAddress: req.ip,
    });
    res.json({ data });
  } catch (error) {
    next(error);
  }
});

permissionsRouter.post("/roles/employee/reset", async (req, res, next) => {
  try {
    const data = await resetEmployeeTemplate({ actorId: req.authUser!.id, ipAddress: req.ip });
    res.json({ data });
  } catch (error) {
    next(error);
  }
});

permissionsRouter.put("/users/:id", async (req, res, next) => {
  try {
    const input = setPermissionsSchema.parse(req.body);
    const data = await setUserPermissions(String(req.params.id), input, {
      actorId: req.authUser!.id,
      ipAddress: req.ip,
    });
    res.json({ data });
  } catch (error) {
    next(error);
  }
});

permissionsRouter.post("/users/:id/reset", async (req, res, next) => {
  try {
    const data = await resetUserPermissions(String(req.params.id), {
      actorId: req.authUser!.id,
      ipAddress: req.ip,
    });
    res.json({ data });
  } catch (error) {
    next(error);
  }
});
