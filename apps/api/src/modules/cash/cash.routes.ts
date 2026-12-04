import { Router } from "express";
import {
  cashCountSchema,
  closeCashShiftSchema,
  createCashMovementSchema,
  openCashShiftSchema,
} from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { hasPermission } from "../../services/permissions.service.js";
import { toNumber } from "../catalog/catalog.utils.js";
import {
  closeCashShift,
  createCashCount,
  createCashMovement,
  getOpenShift,
  getShiftById,
  listShifts,
  openCashShift,
  serializeShiftList,
  summarizeShift,
} from "./cash.service.js";

export const cashRouter = Router();

cashRouter.use(requireAuth);

cashRouter.get("/shift", requirePermission("cash:view"), async (_req, res, next) => {
  try {
    const open = await getOpenShift();
    if (!open) {
      res.json({ data: null });
      return;
    }
    const shift = await getShiftById(open.id);
    res.json({ data: summarizeShift(shift) });
  } catch (error) {
    next(error);
  }
});

cashRouter.get("/shifts", requirePermission("cash:view"), async (req, res, next) => {
  try {
    const result = await listShifts({
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
    });
    res.json({ data: serializeShiftList(result.data), meta: result.meta });
  } catch (error) {
    next(error);
  }
});

cashRouter.get("/shifts/:id", requirePermission("cash:view"), async (req, res, next) => {
  try {
    const shift = await getShiftById(req.params.id!);
    res.json({ data: summarizeShift(shift) });
  } catch (error) {
    next(error);
  }
});

cashRouter.post("/shift/open", requirePermission("cash:create"), async (req, res, next) => {
  try {
    const input = openCashShiftSchema.parse(req.body);
    const shift = await openCashShift(input, req.authUser!.id, req.ip);
    const detail = await getShiftById(shift.id);
    res.status(201).json({ data: summarizeShift(detail) });
  } catch (error) {
    next(error);
  }
});

cashRouter.post("/movements", requirePermission("cash:create"), async (req, res, next) => {
  try {
    const input = createCashMovementSchema.parse(req.body);
    if (input.type === "WITHDRAWAL" && !hasPermission(req.authUser, "cash:authorize")) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "No autorizado para registrar retiros" },
      });
      return;
    }
    const movement = await createCashMovement(input, req.authUser!.id, req.ip);
    res.status(201).json({
      data: {
        id: movement.id,
        type: movement.type,
        amount: toNumber(movement.amount),
        reason: movement.reason,
        createdAt: movement.createdAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

cashRouter.post("/count", requirePermission("cash:create"), async (req, res, next) => {
  try {
    const input = cashCountSchema.parse(req.body);
    const count = await createCashCount(input, req.authUser!.id, req.ip);
    res.status(201).json({
      data: {
        id: count.id,
        kind: count.kind,
        expectedCash: toNumber(count.expectedCash),
        countedCash: toNumber(count.countedCash),
        difference: toNumber(count.difference),
        notes: count.notes,
        createdAt: count.createdAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

cashRouter.post("/shift/close", requirePermission("cash:create"), async (req, res, next) => {
  try {
    const input = closeCashShiftSchema.parse(req.body);
    const closed = await closeCashShift(input, req.authUser!.id, req.ip);
    const detail = await getShiftById(closed.id);
    res.json({ data: summarizeShift(detail) });
  } catch (error) {
    next(error);
  }
});
