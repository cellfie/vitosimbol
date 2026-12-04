import { Router } from "express";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { listUnits } from "./units.service.js";

export const unitsRouter = Router();

unitsRouter.use(requireAuth, requirePermission("products:view"));

unitsRouter.get("/", async (req, res, next) => {
  try {
    const includeInactive = req.query.includeInactive === "true";
    const units = await listUnits(includeInactive);
    res.json({ data: units });
  } catch (error) {
    next(error);
  }
});
