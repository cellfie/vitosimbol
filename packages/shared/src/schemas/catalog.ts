import { z } from "zod";

export const createCategorySchema = z.object({
  brandId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

export const updateCategorySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

const productFieldsSchema = z.object({
  brandId: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  baseUnitId: z.string().uuid(),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  sku: z.string().trim().max(64).nullable().optional(),
  barcode: z.string().trim().max(64).nullable().optional(),
  costPrice: z.coerce.number().nonnegative(),
  /** Precio por unidad base (kg). */
  salePrice: z.coerce.number().nonnegative(),
  /** Precio por unidad intacta / cuarta. Obligatorio si dualMode. */
  unitSalePrice: z.coerce.number().nonnegative().nullable().optional(),
  minStock: z.coerce.number().nonnegative().optional(),
  /** Stock al alta en unidad base / kg abiertos (0 permitido). Se registra como OPENING. */
  initialStock: z.coerce.number().nonnegative().optional(),
  /** Unidades intactas al alta (solo dualMode). */
  initialIntactUnits: z.coerce.number().nonnegative().optional(),
  /** Vencimiento del lote de stock inicial (si trackExpiry / stock inicial > 0). */
  initialExpiresAt: z.coerce.date().nullable().optional(),
  /** Fiambres: unidades intactas + kg abiertos. */
  dualMode: z.boolean().optional(),
  /** Peso de una unidad intacta en unidad base. Obligatorio si dualMode. */
  unitWeight: z.coerce.number().positive().nullable().optional(),
  trackExpiry: z.boolean().optional(),
  isActive: z.boolean().optional(),
  imageUrl: z.string().max(500).nullable().optional(),
});

function refineDualMode(
  value: {
    dualMode?: boolean;
    unitWeight?: number | null;
    unitSalePrice?: number | null;
  },
  ctx: z.RefinementCtx,
) {
  if (!value.dualMode) return;
  if (value.unitWeight == null || value.unitWeight <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Indicá el peso de una unidad intacta",
      path: ["unitWeight"],
    });
  }
  if (value.unitSalePrice == null || value.unitSalePrice < 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Indicá el precio por cuarta",
      path: ["unitSalePrice"],
    });
  }
}

export const createProductSchema = productFieldsSchema.superRefine((value, ctx) => {
  refineDualMode(value, ctx);
});

export const updateProductSchema = productFieldsSchema
  .omit({ initialStock: true, initialExpiresAt: true, initialIntactUnits: true })
  .partial()
  .superRefine((value, ctx) => {
    if (!value.dualMode) return;
    if (
      value.unitWeight !== undefined &&
      (value.unitWeight == null || value.unitWeight <= 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Indicá el peso de una unidad intacta",
        path: ["unitWeight"],
      });
    }
    if (
      value.unitSalePrice !== undefined &&
      (value.unitSalePrice == null || value.unitSalePrice < 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Indicá el precio por cuarta",
        path: ["unitSalePrice"],
      });
    }
  });

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export function calcMarginPercent(costPrice: number, salePrice: number): number | null {
  if (salePrice <= 0) return null;
  return Number((((salePrice - costPrice) / salePrice) * 100).toFixed(2));
}
