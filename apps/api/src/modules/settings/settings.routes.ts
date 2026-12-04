import { Router } from "express";
import {
  updateBrandSettingsSchema,
  updateBusinessProfileSchema,
  updateNotificationRuleSchema,
  updateOperationalLimitsSchema,
  updatePaymentMethodSettingsSchema,
  updateSystemPreferencesSchema,
  updateTicketTemplateSchema,
  updateWhatsappTemplateSchema,
} from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { prisma } from "../../config/prisma.js";
import {
  getSettingsBundle,
  renderWhatsappPreview,
  updateBrandSettings,
  updateBusinessProfile,
  updateNotificationRule,
  updateOperationalLimits,
  updatePaymentMethodSettings,
  updateSystemPreferences,
  updateTicketTemplate,
  updateWhatsappTemplate,
} from "./settings.service.js";

export const settingsRouter = Router();

settingsRouter.use(requireAuth);

settingsRouter.get("/", requirePermission("settings:view"), async (_req, res, next) => {
  try {
    const data = await getSettingsBundle();
    res.json({ data });
  } catch (error) {
    next(error);
  }
});

settingsRouter.patch("/business", requirePermission("settings:edit"), async (req, res, next) => {
  try {
    const input = updateBusinessProfileSchema.parse(req.body);
    await updateBusinessProfile(input, req.authUser!.id, req.ip);
    res.json({ data: await getSettingsBundle() });
  } catch (error) {
    next(error);
  }
});

settingsRouter.patch(
  "/brands/:id",
  requirePermission("settings:edit"),
  async (req, res, next) => {
    try {
      const input = updateBrandSettingsSchema.parse(req.body);
      await updateBrandSettings(req.params.id!, input, req.authUser!.id, req.ip);
      res.json({ data: await getSettingsBundle() });
    } catch (error) {
      next(error);
    }
  },
);

settingsRouter.patch("/limits", requirePermission("settings:edit"), async (req, res, next) => {
  try {
    const input = updateOperationalLimitsSchema.parse(req.body);
    await updateOperationalLimits(input, req.authUser!.id, req.ip);
    res.json({ data: await getSettingsBundle() });
  } catch (error) {
    next(error);
  }
});

settingsRouter.patch(
  "/tickets/:code",
  requirePermission("settings:edit"),
  async (req, res, next) => {
    try {
      const input = updateTicketTemplateSchema.parse(req.body);
      await updateTicketTemplate(req.params.code!, input, req.authUser!.id, req.ip);
      res.json({ data: await getSettingsBundle() });
    } catch (error) {
      next(error);
    }
  },
);

settingsRouter.patch("/whatsapp", requirePermission("settings:edit"), async (req, res, next) => {
  try {
    const input = updateWhatsappTemplateSchema.parse(req.body);
    await updateWhatsappTemplate(input, req.authUser!.id, req.ip);
    res.json({ data: await getSettingsBundle() });
  } catch (error) {
    next(error);
  }
});

settingsRouter.post(
  "/whatsapp/preview",
  requirePermission("settings:view"),
  async (req, res, next) => {
    try {
      const body = typeof req.body?.body === "string" ? req.body.body : "";
      res.json({ data: { preview: renderWhatsappPreview(body) } });
    } catch (error) {
      next(error);
    }
  },
);

settingsRouter.patch(
  "/notifications",
  requirePermission("settings:edit"),
  async (req, res, next) => {
    try {
      const input = updateNotificationRuleSchema.parse(req.body);
      await updateNotificationRule(input, req.authUser!.id, req.ip);
      res.json({ data: await getSettingsBundle() });
    } catch (error) {
      next(error);
    }
  },
);

settingsRouter.patch("/system", requirePermission("settings:edit"), async (req, res, next) => {
  try {
    const input = updateSystemPreferencesSchema.parse(req.body);
    await updateSystemPreferences(input, req.authUser!.id, req.ip);
    res.json({ data: await getSettingsBundle() });
  } catch (error) {
    next(error);
  }
});

settingsRouter.patch(
  "/payment-methods/:id",
  requirePermission("settings:edit"),
  async (req, res, next) => {
    try {
      const input = updatePaymentMethodSettingsSchema.parse(req.body);
      await updatePaymentMethodSettings(req.params.id!, input, req.authUser!.id, req.ip);
      res.json({ data: await getSettingsBundle() });
    } catch (error) {
      next(error);
    }
  },
);

settingsRouter.get("/audit", requirePermission("audit:view"), async (req, res, next) => {
  try {
    const take = Math.min(Number(req.query.limit ?? 50), 200);
    const logs = await prisma.auditLog.findMany({
      take,
      orderBy: { createdAt: "desc" },
      include: {
        actor: { select: { id: true, username: true, fullName: true } },
      },
    });
    res.json({
      data: logs.map((l) => ({
        id: l.id,
        action: l.action,
        entityType: l.entityType,
        entityId: l.entityId,
        summary: l.summary,
        createdAt: l.createdAt,
        actor: l.actor,
      })),
    });
  } catch (error) {
    next(error);
  }
});
