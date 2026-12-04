import { z } from "zod";
import { SANDWICH_LAYER_LABELS } from "../constants/sandwiches.js";

export const sandwichLayerLabelSchema = z.enum(SANDWICH_LAYER_LABELS);

export const sandwichRecipeItemInputSchema = z.object({
  ingredientId: z.string().uuid(),
  quantity: z.coerce.number().positive("La cantidad debe ser mayor a 0"),
  sortOrder: z.coerce.number().int().min(0).optional(),
  layerLabel: sandwichLayerLabelSchema.optional(),
  isOptional: z.boolean().optional(),
});

const sandwichProductCreateSchema = z.object({
  brandId: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  baseUnitId: z.string().uuid(),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  sku: z.string().trim().max(64).nullable().optional(),
  barcode: z.string().trim().max(64).nullable().optional(),
  minStock: z.coerce.number().nonnegative().optional(),
  trackExpiry: z.boolean().optional(),
});

export const createSandwichRecipeSchema = z
  .object({
    productId: z.string().uuid().optional(),
    product: sandwichProductCreateSchema.optional(),
    name: z.string().trim().min(2).max(160),
    description: z.string().trim().max(1000).nullable().optional(),
    /** @deprecated Ya no se usa para el precio; se acepta por compatibilidad. */
    targetMarginPercent: z.coerce.number().min(0).max(99.99).optional(),
    extraCost: z.coerce.number().nonnegative().optional(),
    finalPrice: z.coerce.number().positive().optional(),
    items: z.array(sandwichRecipeItemInputSchema).min(1, "Agregá al menos un ingrediente"),
  })
  .superRefine((data, ctx) => {
    if (!data.productId && !data.product) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Indicá productId o los datos del producto sándwich",
        path: ["productId"],
      });
    }
    const ids = data.items.map((i) => i.ingredientId);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "No se puede repetir el mismo ingrediente",
        path: ["items"],
      });
    }
  });

export const updateSandwichRecipeSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    targetMarginPercent: z.coerce.number().min(0).max(99.99).optional(),
    extraCost: z.coerce.number().nonnegative().optional(),
    finalPrice: z.coerce.number().positive().optional(),
    isActive: z.boolean().optional(),
    syncProductPrice: z.boolean().optional(),
    items: z.array(sandwichRecipeItemInputSchema).min(1).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.items) {
      const ids = data.items.map((i) => i.ingredientId);
      if (new Set(ids).size !== ids.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "No se puede repetir el mismo ingrediente",
          path: ["items"],
        });
      }
    }
  });

export const sandwichCostPreviewSchema = z.object({
  items: z.array(sandwichRecipeItemInputSchema).min(1),
  extraCost: z.coerce.number().nonnegative().optional(),
  /** @deprecated Ya no se usa para el precio; se acepta por compatibilidad. */
  targetMarginPercent: z.coerce.number().min(0).max(99.99).optional(),
  finalPrice: z.coerce.number().positive().optional(),
});

export type CreateSandwichRecipeInput = z.infer<typeof createSandwichRecipeSchema>;
export type UpdateSandwichRecipeInput = z.infer<typeof updateSandwichRecipeSchema>;
export type SandwichCostPreviewInput = z.infer<typeof sandwichCostPreviewSchema>;
export type SandwichRecipeItemInput = z.infer<typeof sandwichRecipeItemInputSchema>;
