import { Router } from "express";
import {
  createPurchaseSchema,
  createSupplierSchema,
  supplierAdjustmentSchema,
  supplierPaymentSchema,
  updateSupplierSchema,
  voidPurchaseSchema,
} from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { toNumber } from "../catalog/catalog.utils.js";
import {
  adjustSupplierBalance,
  createPurchase,
  createSupplier,
  getPurchase,
  getSupplierDetail,
  listPurchases,
  listSuppliers,
  receivePurchase,
  registerSupplierPayment,
  serializeLedger,
  serializePurchase,
  serializeSupplier,
  updateSupplier,
  voidPurchase,
} from "./purchases.service.js";

export const purchasesRouter = Router();
export const suppliersRouter = Router();

purchasesRouter.use(requireAuth);
suppliersRouter.use(requireAuth);

suppliersRouter.get("/", requirePermission("suppliers:view"), async (req, res, next) => {
  try {
    const statusRaw = typeof req.query.status === "string" ? req.query.status : undefined;
    const status =
      statusRaw === "inactive" || statusRaw === "all" || statusRaw === "active"
        ? statusRaw
        : undefined;
    const result = await listSuppliers({
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      status,
      includeInactive: req.query.includeInactive === "true",
      withBalanceOnly: req.query.withBalanceOnly === "true",
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    res.json({
      data: result.data.map(serializeSupplier),
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
});

suppliersRouter.get("/:id", requirePermission("suppliers:view"), async (req, res, next) => {
  try {
    const detail = await getSupplierDetail(req.params.id!);
    res.json({
      data: {
        ...serializeSupplier(detail.supplier),
        ledger: serializeLedger(detail.ledger),
        purchases: detail.purchases.map((p) => ({
          id: p.id,
          number: p.number,
          status: p.status,
          total: toNumber(p.total),
          createdAt: p.createdAt,
          receivedAt: p.receivedAt,
          itemCount: p.items.length,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
});

suppliersRouter.post("/", requirePermission("suppliers:create"), async (req, res, next) => {
  try {
    const input = createSupplierSchema.parse(req.body);
    const supplier = await createSupplier(input, req.authUser!.id, req.ip);
    res.status(201).json({ data: serializeSupplier(supplier) });
  } catch (error) {
    next(error);
  }
});

suppliersRouter.patch("/:id", requirePermission("suppliers:edit"), async (req, res, next) => {
  try {
    const input = updateSupplierSchema.parse(req.body);
    const supplier = await updateSupplier(req.params.id!, input, req.authUser!.id, req.ip);
    res.json({ data: serializeSupplier(supplier) });
  } catch (error) {
    next(error);
  }
});

suppliersRouter.post(
  "/:id/payments",
  requirePermission("suppliers:edit"),
  async (req, res, next) => {
    try {
      const input = supplierPaymentSchema.parse(req.body);
      const result = await registerSupplierPayment(
        req.params.id!,
        input,
        req.authUser!.id,
        req.ip,
      );
      res.status(201).json({
        data: {
          ledger: serializeLedger([result.entry])[0],
          balanceAfter: result.balanceAfter,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

suppliersRouter.post(
  "/:id/adjustments",
  requirePermission("suppliers:edit"),
  async (req, res, next) => {
    try {
      const input = supplierAdjustmentSchema.parse(req.body);
      const result = await adjustSupplierBalance(
        req.params.id!,
        input,
        req.authUser!.id,
        req.ip,
      );
      res.status(201).json({
        data: {
          ledger: serializeLedger([result.entry])[0],
          balanceAfter: result.balanceAfter,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

purchasesRouter.get("/", requirePermission("purchases:view"), async (req, res, next) => {
  try {
    const result = await listPurchases({
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      supplierId: typeof req.query.supplierId === "string" ? req.query.supplierId : undefined,
    });
    res.json({
      data: result.data.map(serializePurchase),
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
});

purchasesRouter.get("/:id", requirePermission("purchases:view"), async (req, res, next) => {
  try {
    const purchase = await getPurchase(req.params.id!);
    res.json({ data: serializePurchase(purchase) });
  } catch (error) {
    next(error);
  }
});

purchasesRouter.post("/", requirePermission("purchases:create"), async (req, res, next) => {
  try {
    const input = createPurchaseSchema.parse(req.body);
    const purchase = await createPurchase(input, req.authUser!.id, req.ip);
    res.status(201).json({ data: serializePurchase(purchase) });
  } catch (error) {
    next(error);
  }
});

purchasesRouter.post(
  "/:id/receive",
  requirePermission("purchases:authorize"),
  async (req, res, next) => {
    try {
      const purchase = await receivePurchase(req.params.id!, req.authUser!.id, req.ip);
      res.json({ data: serializePurchase(purchase) });
    } catch (error) {
      next(error);
    }
  },
);

purchasesRouter.post(
  "/:id/void",
  requirePermission("purchases:authorize"),
  async (req, res, next) => {
    try {
      const input = voidPurchaseSchema.parse(req.body);
      const purchase = await voidPurchase(req.params.id!, input, req.authUser!.id, req.ip);
      res.json({ data: serializePurchase(purchase) });
    } catch (error) {
      next(error);
    }
  },
);
