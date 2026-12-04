import { z } from "zod";

export const createCustomerSchema = z.object({
  name: z.string().trim().min(2).max(160),
  phone: z.string().trim().max(40).nullable().optional(),
  email: z
    .union([z.string().trim().email().max(160), z.literal(""), z.null()])
    .optional(),
  document: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(255).nullable().optional(),
  creditEnabled: z.boolean().optional(),
  creditLimit: z.coerce.number().nonnegative().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const updateCustomerSchema = createCustomerSchema.partial();

export const customerPaymentSchema = z.object({
  amount: z.coerce.number().positive("El monto debe ser mayor a 0"),
  /** CASH | TRANSFER | MERCADOPAGO | DEBIT | CREDIT */
  paymentMethodCode: z.string().trim().min(1).max(32),
  notes: z.string().trim().max(255).nullable().optional(),
  /** Si es efectivo y hay turno abierto, registra ingreso en caja. */
  registerInCash: z.boolean().optional(),
});

export const customerAdjustmentSchema = z.object({
  /** Positivo = aumenta deuda; negativo = baja deuda. */
  amount: z.coerce
    .number()
    .refine((n) => n !== 0, "El ajuste no puede ser 0"),
  reason: z.string().trim().min(3).max(255),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type CustomerPaymentInput = z.infer<typeof customerPaymentSchema>;
export type CustomerAdjustmentInput = z.infer<typeof customerAdjustmentSchema>;
