import { z } from "zod";
import { CASH_MOVEMENT_TYPES } from "../constants/cash.js";

const dateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Usá fecha YYYY-MM-DD");

const reportRangeBaseSchema = z.object({
  from: dateString,
  to: dateString,
  brandId: z.string().uuid().optional(),
});

function refineRange<T extends { from: string; to: string }>(
  data: T,
  ctx: z.RefinementCtx,
) {
  if (data.from > data.to) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "La fecha desde no puede ser mayor que hasta",
      path: ["from"],
    });
  }
}

export const reportRangeSchema = reportRangeBaseSchema.superRefine(refineRange);

export const reportExportKindSchema = z.enum([
  "sales",
  "inventory-low",
  "receivables",
  "payables",
  "ledger",
]);

export const reportExportSchema = reportRangeBaseSchema
  .extend({
    kind: reportExportKindSchema,
  })
  .superRefine(refineRange);

export const REPORT_LEDGER_CATEGORIES = [
  "all",
  "sales",
  "movements",
  "income",
  "outflow",
  "voids",
] as const;

export type ReportLedgerCategory = (typeof REPORT_LEDGER_CATEGORIES)[number];

export const reportLedgerSchema = reportRangeBaseSchema
  .extend({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    category: z.enum(REPORT_LEDGER_CATEGORIES).default("all"),
    q: z.string().trim().max(120).optional(),
    movementType: z.enum(CASH_MOVEMENT_TYPES).optional(),
  })
  .superRefine(refineRange);

export type ReportRangeInput = z.infer<typeof reportRangeSchema>;
export type ReportExportInput = z.infer<typeof reportExportSchema>;
export type ReportExportKind = z.infer<typeof reportExportKindSchema>;
export type ReportLedgerInput = z.infer<typeof reportLedgerSchema>;