import { z } from "zod";

export const createSupplierSchema = z.object({
  name: z.string().trim().min(2).max(160),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z
    .union([z.string().trim().email().max(160), z.literal(""), z.null()])
    .optional(),
  document: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(255).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const updateSupplierSchema = createSupplierSchema.partial();

export const purchaseItemSchema = z.object({
  productId: z.string().uuid(),
  /** Cantidad en unidad base del producto (kg si es dual). */
  quantity: z.coerce.number().positive("La cantidad debe ser mayor a 0"),
  /** Costo por unidad base (kg si es dual). */
  unitCost: z.coerce.number().nonnegative("El costo no puede ser negativo"),
  expiresAt: z.coerce.date().nullable().optional(),
  /** Si se envía, actualiza el precio de venta del producto al recibir. */
  salePrice: z.coerce.number().nonnegative().nullable().optional(),
  /** Precio por cuarta (solo dual). Se aplica al recibir si viene informado. */
  unitSalePrice: z.coerce.number().nonnegative().nullable().optional(),
});

export const createPurchaseSchema = z.object({
  supplierId: z.string().uuid(),
  notes: z.string().trim().max(255).nullable().optional(),
  items: z.array(purchaseItemSchema).min(1, "Agregá al menos un ítem"),
  /** Si true, recibe stock e impacta deuda en el mismo alta. */
  receiveNow: z.boolean().optional(),
});

export const voidPurchaseSchema = z.object({
  reason: z.string().trim().min(3).max(255),
});

export const supplierPaymentSchema = z.object({
  amount: z.coerce.number().positive("El monto debe ser mayor a 0"),
  paymentMethodCode: z.string().trim().min(1).max(32),
  notes: z.string().trim().max(255).nullable().optional(),
  /** Si es efectivo y hay turno abierto, registra egreso en caja. */
  registerInCash: z.boolean().optional(),
});

export const supplierAdjustmentSchema = z.object({
  /** Positivo = aumentamos lo que debemos; negativo = bajamos. */
  amount: z.coerce.number().refine((n) => n !== 0, "El ajuste no puede ser 0"),
  reason: z.string().trim().min(3).max(255),
});

export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
export type VoidPurchaseInput = z.infer<typeof voidPurchaseSchema>;
export type SupplierPaymentInput = z.infer<typeof supplierPaymentSchema>;
export type SupplierAdjustmentInput = z.infer<typeof supplierAdjustmentSchema>;
export type PurchaseItemInput = z.infer<typeof purchaseItemSchema>;
