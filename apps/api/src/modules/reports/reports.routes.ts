import { Router } from "express";
import {
  reportExportSchema,
  reportLedgerSchema,
  reportRangeSchema,
} from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { exportLimiter } from "../../middlewares/rate-limit.js";
import { hasPermission } from "../../services/permissions.service.js";
import {
  buildReportCsv,
  getReportsDashboard,
  getReportsLedger,
} from "./reports.service.js";

export const reportsRouter = Router();

reportsRouter.use(requireAuth);

reportsRouter.get("/dashboard", requirePermission("reports:view"), async (req, res, next) => {
  try {
    const input = reportRangeSchema.parse({
      from: req.query.from,
      to: req.query.to,
      brandId: typeof req.query.brandId === "string" ? req.query.brandId : undefined,
    });
    const includeSensitive = hasPermission(req.authUser, "reports:sensitive");
    const data = await getReportsDashboard(input, includeSensitive);
    res.json({ data });
  } catch (error) {
    next(error);
  }
});

reportsRouter.get("/ledger", requirePermission("reports:view"), async (req, res, next) => {
  try {
    const input = reportLedgerSchema.parse({
      from: req.query.from,
      to: req.query.to,
      brandId: typeof req.query.brandId === "string" ? req.query.brandId : undefined,
      page: req.query.page,
      limit: req.query.limit,
      category: req.query.category,
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      movementType:
        typeof req.query.movementType === "string" ? req.query.movementType : undefined,
    });
    const result = await getReportsLedger(input);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

reportsRouter.get("/export", exportLimiter, requirePermission("reports:export"), async (req, res, next) => {
  try {
    const input = reportExportSchema.parse({
      kind: req.query.kind,
      from: req.query.from,
      to: req.query.to,
      brandId: typeof req.query.brandId === "string" ? req.query.brandId : undefined,
    });
    const includeSensitive = hasPermission(req.authUser, "reports:sensitive");
    const csv = await buildReportCsv(input.kind, input, includeSensitive);
    const filename = `reporte-${input.kind}-${input.from}_${input.to}.csv`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (error) {
    next(error);
  }
});