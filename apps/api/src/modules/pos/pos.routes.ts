import { Router } from "express";
import {
  addSalePaymentSchema,
  composeWhatsappSchema,
  createPosSaleSchema,
  openCashShiftSchema,
  updateFulfillmentSchema,
  updateSaleDetailsSchema,
  voidPosSaleSchema,
  voidSalePaymentSchema,
} from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { salesWriteLimiter } from "../../middlewares/rate-limit.js";
import { hasPermission } from "../../services/permissions.service.js";
import { composeSaleWhatsapp } from "../messaging/whatsapp.service.js";
import {
  addSalePayment,
  buildTicket,
  createSale,
  getOpenShift,
  getSale,
  listPaymentMethods,
  listPosCatalog,
  listSales,
  openCashShift,
  serializeOneSale,
  serializeSales,
  updateFulfillment,
  updateSaleDetails,
  voidSale,
  voidSalePayment,
} from "./pos.service.js";

export const posRouter = Router();

posRouter.use(requireAuth);

posRouter.get("/catalog", requirePermission("pos:view"), async (req, res, next) => {
  try {
    const data = await listPosCatalog({
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      brandId: typeof req.query.brandId === "string" ? req.query.brandId : undefined,
      categoryId: typeof req.query.categoryId === "string" ? req.query.categoryId : undefined,
      sandwichesOnly: req.query.sandwichesOnly === "true",
    });
    res.json({ data });
  } catch (error) {
    next(error);
  }
});

posRouter.get("/payment-methods", requirePermission("pos:view"), async (_req, res, next) => {
  try {
    const rows = await listPaymentMethods();
    res.json({
      data: rows.map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        isCash: m.isCash,
        requiresConfirmation: m.requiresConfirmation,
        sortOrder: m.sortOrder,
      })),
    });
  } catch (error) {
    next(error);
  }
});

posRouter.get("/shift", requirePermission("pos:view"), async (_req, res, next) => {
  try {
    const shift = await getOpenShift();
    res.json({
      data: shift
        ? {
            id: shift.id,
            status: shift.status,
            openingFloat: Number(shift.openingFloat.toString()),
            openedAt: shift.openedAt,
            notes: shift.notes,
            register: shift.register,
          }
        : null,
    });
  } catch (error) {
    next(error);
  }
});

posRouter.post("/shift/open", requirePermission("pos:create"), async (req, res, next) => {
  try {
    const input = openCashShiftSchema.parse(req.body);
    const shift = await openCashShift(input, req.authUser!.id, req.ip);
    res.status(201).json({
      data: {
        id: shift.id,
        status: shift.status,
        openingFloat: Number(shift.openingFloat.toString()),
        openedAt: shift.openedAt,
        notes: shift.notes,
        register: shift.register,
      },
    });
  } catch (error) {
    next(error);
  }
});

posRouter.get("/sales", requirePermission("pos:view"), async (req, res, next) => {
  try {
    const result = await listSales({
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      saleKind: typeof req.query.saleKind === "string" ? req.query.saleKind : undefined,
      fulfillmentStatus:
        typeof req.query.fulfillmentStatus === "string" ? req.query.fulfillmentStatus : undefined,
      paymentStatus:
        typeof req.query.paymentStatus === "string" ? req.query.paymentStatus : undefined,
      cashShiftId:
        typeof req.query.cashShiftId === "string" ? req.query.cashShiftId : undefined,
      q: typeof req.query.q === "string" ? req.query.q : undefined,
    });
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    res.json({
      data: serializeSales(result.data, includeSensitive),
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
});

posRouter.get("/sales/:id", requirePermission("pos:view"), async (req, res, next) => {
  try {
    const sale = await getSale(req.params.id!);
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    res.json({ data: serializeOneSale(sale, includeSensitive) });
  } catch (error) {
    next(error);
  }
});

posRouter.get("/sales/:id/ticket", requirePermission("pos:view"), async (req, res, next) => {
  try {
    const sale = await getSale(req.params.id!);
    res.json({ data: await buildTicket(sale) });
  } catch (error) {
    next(error);
  }
});

posRouter.post(
  "/sales/:id/whatsapp",
  requirePermission("pos:view"),
  async (req, res, next) => {
    try {
      const input = composeWhatsappSchema.parse(req.body ?? {});
      const data = await composeSaleWhatsapp(req.params.id!, {
        phone: input.phone,
        actorId: req.authUser!.id,
        ip: req.ip,
      });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  },
);

posRouter.post("/sales", salesWriteLimiter, requirePermission("pos:create"), async (req, res, next) => {
  try {
    const input = createPosSaleSchema.parse(req.body);
    if (input.allowNegativeStock && !hasPermission(req.authUser, "inventory:authorize")) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "No autorizado para stock negativo" },
      });
      return;
    }
    const hasAdjustment =
      (input.discountAmount ?? 0) > 0 ||
      (input.surchargeAmount ?? 0) > 0 ||
      input.items.some((item) => (item.discountAmount ?? 0) > 0);
    if (hasAdjustment && !hasPermission(req.authUser, "pos:discount")) {
      res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "No tenés permiso para aplicar descuentos o recargos",
        },
      });
      return;
    }
    const sale = await createSale(input, req.authUser!.id, req.ip);
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    res.status(201).json({ data: serializeOneSale(sale, includeSensitive) });
  } catch (error) {
    next(error);
  }
});

posRouter.post("/sales/:id/void", requirePermission("pos:void"), async (req, res, next) => {
  try {
    const input = voidPosSaleSchema.parse(req.body);
    const sale = await voidSale(req.params.id!, input, req.authUser!.id, req.ip);
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    res.json({ data: serializeOneSale(sale, includeSensitive) });
  } catch (error) {
    next(error);
  }
});

posRouter.post(
  "/sales/:id/payments",
  requirePermission("pos:create"),
  async (req, res, next) => {
    try {
      const input = addSalePaymentSchema.parse(req.body);
      const sale = await addSalePayment(req.params.id!, input, req.authUser!.id, req.ip);
      const includeSensitive = hasPermission(req.authUser, "products:sensitive");
      res.status(201).json({ data: serializeOneSale(sale, includeSensitive) });
    } catch (error) {
      next(error);
    }
  },
);

posRouter.post(
  "/sales/:id/payments/:paymentId/void",
  requirePermission("pos:create"),
  async (req, res, next) => {
    try {
      const input = voidSalePaymentSchema.parse(req.body ?? {});
      const sale = await voidSalePayment(
        req.params.id!,
        req.params.paymentId!,
        input,
        req.authUser!.id,
        req.ip,
      );
      const includeSensitive = hasPermission(req.authUser, "products:sensitive");
      res.json({ data: serializeOneSale(sale, includeSensitive) });
    } catch (error) {
      next(error);
    }
  },
);

posRouter.patch(
  "/sales/:id/fulfillment",
  requirePermission("pos:create"),
  async (req, res, next) => {
    try {
      const input = updateFulfillmentSchema.parse(req.body);
      const sale = await updateFulfillment(req.params.id!, input, req.authUser!.id, req.ip);
      const includeSensitive = hasPermission(req.authUser, "products:sensitive");
      res.json({ data: serializeOneSale(sale, includeSensitive) });
    } catch (error) {
      next(error);
    }
  },
);

posRouter.patch("/sales/:id", requirePermission("pos:create"), async (req, res, next) => {
  try {
    const input = updateSaleDetailsSchema.parse(req.body);
    const sale = await updateSaleDetails(req.params.id!, input, req.authUser!.id, req.ip);
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    res.json({ data: serializeOneSale(sale, includeSensitive) });
  } catch (error) {
    next(error);
  }
});
