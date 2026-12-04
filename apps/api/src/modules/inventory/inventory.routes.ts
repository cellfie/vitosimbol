import { Router } from "express";
import {
  closeIntactUnitSchema,
  openIntactUnitSchema,
  stockAdjustmentSchema,
  stockEntrySchema,
  stockWasteSchema,
} from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { hasPermission } from "../../services/permissions.service.js";
import {
  closeProductUnit,
  createStockAdjustment,
  createStockEntry,
  createStockWaste,
  listBalances,
  listLots,
  listMovements,
  openProductUnit,
} from "./inventory.service.js";

export const inventoryRouter = Router();

inventoryRouter.use(requireAuth);

inventoryRouter.get("/balances", requirePermission("inventory:view"), async (req, res, next) => {
  try {
    const data = await listBalances({
      brandId: typeof req.query.brandId === "string" ? req.query.brandId : undefined,
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      lowStockOnly: req.query.lowStockOnly === "true",
      includeZero: req.query.includeZero === "true",
      includeInactive: req.query.includeInactive === "true",
    });
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    res.json({
      data: includeSensitive
        ? data
        : data.map((row) => {
            const { avgUnitCost, inventoryValue, ...rest } = row;
            void avgUnitCost;
            void inventoryValue;
            return rest;
          }),
    });
  } catch (error) {
    next(error);
  }
});

inventoryRouter.get("/movements", requirePermission("inventory:view"), async (req, res, next) => {
  try {
    const result = await listMovements({
      productId: typeof req.query.productId === "string" ? req.query.productId : undefined,
      type: typeof req.query.type === "string" ? req.query.type : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
    });
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    res.json({
      data: includeSensitive
        ? result.data
        : result.data.map((row) => {
            const { unitCost, avgCostAfter, ...rest } = row;
            void unitCost;
            void avgCostAfter;
            return rest;
          }),
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
});

inventoryRouter.get("/lots", requirePermission("inventory:view"), async (req, res, next) => {
  try {
    const data = await listLots({
      productId: typeof req.query.productId === "string" ? req.query.productId : undefined,
      expiringWithinDays: req.query.expiringWithinDays
        ? Number(req.query.expiringWithinDays)
        : undefined,
      onlyWithRemaining: req.query.onlyWithRemaining !== "false",
    });
    res.json({ data });
  } catch (error) {
    next(error);
  }
});

inventoryRouter.post("/entries", requirePermission("inventory:create"), async (req, res, next) => {
  try {
    const input = stockEntrySchema.parse(req.body);
    const result = await createStockEntry(input, req.authUser!.id, req.ip);
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
});

inventoryRouter.post(
  "/adjustments",
  requirePermission("inventory:authorize"),
  async (req, res, next) => {
    try {
      const input = stockAdjustmentSchema.parse(req.body);
      if (input.allowNegative && !hasPermission(req.authUser, "inventory:authorize")) {
        res.status(403).json({
          error: { code: "FORBIDDEN", message: "No autorizado para stock negativo" },
        });
        return;
      }
      const result = await createStockAdjustment(input, req.authUser!.id, req.ip);
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.post("/waste", requirePermission("inventory:authorize"), async (req, res, next) => {
  try {
    const input = stockWasteSchema.parse(req.body);
    const result = await createStockWaste(input, req.authUser!.id, req.ip);
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
});

inventoryRouter.post(
  "/open-unit",
  requirePermission("inventory:create"),
  async (req, res, next) => {
    try {
      const input = openIntactUnitSchema.parse(req.body);
      const result = await openProductUnit(input, req.authUser!.id, req.ip);
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  },
);

inventoryRouter.post(
  "/close-unit",
  requirePermission("inventory:create"),
  async (req, res, next) => {
    try {
      const input = closeIntactUnitSchema.parse(req.body);
      const result = await closeProductUnit(input, req.authUser!.id, req.ip);
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  },
);
