import { Router } from "express";
import {
  composeWhatsappSchema,
  createCustomerSchema,
  customerAdjustmentSchema,
  customerPaymentSchema,
  updateCustomerSchema,
} from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { toNumber } from "../catalog/catalog.utils.js";
import { composeCustomerWhatsapp } from "../messaging/whatsapp.service.js";
import {
  adjustCustomerBalance,
  createCustomer,
  getCustomerDetail,
  listCustomers,
  registerCustomerPayment,
  serializeCustomer,
  serializeLedger,
  updateCustomer,
} from "./customers.service.js";

export const customersRouter = Router();

customersRouter.use(requireAuth);

customersRouter.get("/", requirePermission("customers:view"), async (req, res, next) => {
  try {
    const statusRaw = typeof req.query.status === "string" ? req.query.status : undefined;
    const status =
      statusRaw === "inactive" || statusRaw === "all" || statusRaw === "active"
        ? statusRaw
        : undefined;
    const result = await listCustomers({
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      status,
      includeInactive: req.query.includeInactive === "true",
      withBalanceOnly: req.query.withBalanceOnly === "true",
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    res.json({
      data: result.data.map(serializeCustomer),
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
});

customersRouter.get("/:id", requirePermission("customers:view"), async (req, res, next) => {
  try {
    const detail = await getCustomerDetail(req.params.id!);
    res.json({
      data: {
        ...serializeCustomer(detail.customer),
        ledger: serializeLedger(detail.ledger),
        sales: detail.sales.map((s) => ({
          id: s.id,
          number: s.number,
          total: toNumber(s.total),
          status: s.status,
          createdAt: s.createdAt,
          customerName: s.customerName,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
});

customersRouter.post("/", requirePermission("customers:create"), async (req, res, next) => {
  try {
    const input = createCustomerSchema.parse(req.body);
    const customer = await createCustomer(input, req.authUser!.id, req.ip);
    res.status(201).json({ data: serializeCustomer(customer) });
  } catch (error) {
    next(error);
  }
});

customersRouter.patch("/:id", requirePermission("customers:edit"), async (req, res, next) => {
  try {
    const input = updateCustomerSchema.parse(req.body);
    const customer = await updateCustomer(req.params.id!, input, req.authUser!.id, req.ip);
    res.json({ data: serializeCustomer(customer) });
  } catch (error) {
    next(error);
  }
});

customersRouter.post(
  "/:id/payments",
  requirePermission("customers:edit"),
  async (req, res, next) => {
    try {
      const input = customerPaymentSchema.parse(req.body);
      const result = await registerCustomerPayment(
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

customersRouter.post(
  "/:id/adjustments",
  requirePermission("customers:edit"),
  async (req, res, next) => {
    try {
      const input = customerAdjustmentSchema.parse(req.body);
      const result = await adjustCustomerBalance(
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

customersRouter.post(
  "/:id/whatsapp",
  requirePermission("customers:view"),
  async (req, res, next) => {
    try {
      const input = composeWhatsappSchema.parse(req.body ?? {});
      const templateCode =
        input.templateCode === "DEBT" || input.templateCode === "THANKS"
          ? input.templateCode
          : undefined;
      const data = await composeCustomerWhatsapp(req.params.id!, {
        phone: input.phone,
        templateCode,
        actorId: req.authUser!.id,
        ip: req.ip,
      });
      res.json({ data });
    } catch (error) {
      next(error);
    }
  },
);
