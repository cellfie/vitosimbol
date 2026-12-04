import { z } from "zod";
import { INVENTORY_MOVEMENT_TYPES } from "../constants/inventory.js";

export const inventoryMovementTypeSchema = z.enum(INVENTORY_MOVEMENT_TYPES);

/**
 * Dual: por defecto se trabaja en unidades intactas (cuartas).
 * `asIntactUnits=true` → quantity/quantityChange son enteros de unidades.
 * `asIntactUnits=false` → quantity/quantityChange son kg abiertos.
 */
function refineIntactInteger(
  data: { asIntactUnits?: boolean; quantity?: number; quantityChange?: number },
  ctx: z.RefinementCtx,
  field: "quantity" | "quantityChange",
) {
  if (!data.asIntactUnits) return;
  const value = field === "quantity" ? data.quantity : data.quantityChange;
  if (value == null || !Number.isFinite(value)) return;
  if (!Number.isInteger(value)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [field],
      message: "Las unidades intactas deben ser un número entero",
    });
  }
}

export const stockEntrySchema = z
  .object({
    productId: z.string().uuid(),
    quantity: z.coerce.number().positive("La cantidad debe ser mayor a 0"),
    unitCost: z.coerce.number().nonnegative().optional(),
    reason: z.string().trim().min(3).max(255),
    expiresAt: z.coerce.date().nullable().optional(),
    type: z
      .enum(["OPENING", "PURCHASE_IN", "RETURN_IN", "PRODUCTION_IN", "ADJUSTMENT"])
      .optional(),
    /** Si true y el producto es dualMode, `quantity` son unidades intactas. */
    asIntactUnits: z.boolean().optional(),
  })
  .superRefine((data, ctx) => refineIntactInteger(data, ctx, "quantity"));

export const openIntactUnitSchema = z.object({
  productId: z.string().uuid(),
  /** Cantidad de unidades a abrir (default 1). */
  units: z.coerce.number().int().positive().optional(),
});

export type OpenIntactUnitInput = z.infer<typeof openIntactUnitSchema>;

/** Revierte aperturas: vuelve kg abiertos a unidades intactas. */
export const closeIntactUnitSchema = openIntactUnitSchema;
export type CloseIntactUnitInput = z.infer<typeof closeIntactUnitSchema>;

export const stockAdjustmentSchema = z
  .object({
    productId: z.string().uuid(),
    quantityChange: z.coerce.number().refine((n) => n !== 0, "El ajuste no puede ser 0"),
    reason: z.string().trim().min(3).max(255),
    allowNegative: z.boolean().optional(),
    unitCost: z.coerce.number().nonnegative().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
    /** Si true y el producto es dualMode, `quantityChange` son unidades intactas. */
    asIntactUnits: z.boolean().optional(),
  })
  .superRefine((data, ctx) => refineIntactInteger(data, ctx, "quantityChange"));

export const stockWasteSchema = z
  .object({
    productId: z.string().uuid(),
    quantity: z.coerce.number().positive(),
    reason: z.string().trim().min(3).max(255),
    allowNegative: z.boolean().optional(),
    type: z.enum(["WASTE", "EXPIRY"]).optional(),
    expiresAt: z.coerce.date().nullable().optional(),
    /** Si true y el producto es dualMode, `quantity` son unidades intactas. */
    asIntactUnits: z.boolean().optional(),
  })
  .superRefine((data, ctx) => refineIntactInteger(data, ctx, "quantity"));

export type StockEntryInput = z.infer<typeof stockEntrySchema>;
export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;
export type StockWasteInput = z.infer<typeof stockWasteSchema>;
