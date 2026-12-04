import { z } from "zod";
import {
  FULFILLMENT_STATUSES,
  SALE_CHANNELS,
  SALE_ITEM_TYPES,
  SALE_KINDS,
} from "../constants/pos.js";
import { sandwichLayerLabelSchema } from "./sandwiches.js";

export { openCashShiftSchema } from "./cash.js";
export type { OpenCashShiftInput } from "./cash.js";

export const posSaleItemSchema = z
  .object({
    productId: z.string().uuid(),
    quantity: z.coerce.number().positive("La cantidad debe ser mayor a 0"),
    unitPrice: z.coerce.number().nonnegative().optional(),
    discountAmount: z.coerce.number().nonnegative().optional(),
    itemType: z.enum(SALE_ITEM_TYPES).optional(),
    /** UNIT = vender unidades intactas (solo dualMode); WEIGHT = kg abiertos. */
    saleMode: z.enum(["UNIT", "WEIGHT"]).optional(),
    sandwichRecipeId: z.string().uuid().nullable().optional(),
    sandwichMode: z.enum(["MADE_TO_ORDER"]).nullable().optional(),
    /** Overrides de cantidad de ingredientes. */
    sandwichOverrides: z
      .array(
        z.object({
          ingredientId: z.string().uuid(),
          quantity: z.coerce.number().positive(),
          layerLabel: sandwichLayerLabelSchema.optional(),
        }),
      )
      .optional(),
    /**
     * Extras solo para esta venta (p. ej. más queso).
     * `quantity` es por unidad de sándwich, en unidad base del ingrediente.
     * `unitPrice` opcional: cobro por unidad base (default = salePrice del producto).
     */
    sandwichExtras: z
      .array(
        z.object({
          ingredientId: z.string().uuid(),
          quantity: z.coerce.number().positive(),
          unitPrice: z.coerce.number().nonnegative().optional(),
          notes: z.string().trim().max(120).nullable().optional(),
        }),
      )
      .max(20)
      .optional(),
    notes: z.string().trim().max(255).nullable().optional(),
  })
  .superRefine((item, ctx) => {
    if (item.itemType === "SANDWICH_MADE_TO_ORDER" && !item.sandwichRecipeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "El ítem sándwich requiere sandwichRecipeId",
        path: ["sandwichRecipeId"],
      });
    }
    if ((item.sandwichExtras?.length ?? 0) > 0 && item.itemType !== "SANDWICH_MADE_TO_ORDER") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Los extras solo aplican a sándwiches",
        path: ["sandwichExtras"],
      });
    }
  });

export const posSalePaymentSchema = z.object({
  paymentMethodCode: z.string().trim().min(1).max(32),
  amount: z.coerce.number().positive("El monto del pago debe ser mayor a 0"),
  tenderedAmount: z.coerce.number().nonnegative().optional(),
  /** Para medios digitales: el cajero confirma manualmente (sin integración). */
  confirmed: z.boolean().optional(),
  notes: z.string().trim().max(255).nullable().optional(),
});

export const createPosSaleSchema = z
  .object({
    items: z.array(posSaleItemSchema).min(1, "Agregá al menos un producto"),
    /** COUNTER: debe cubrir el total. ORDER: puede ser vacío o parcial. */
    payments: z.array(posSalePaymentSchema).default([]),
    saleKind: z.enum(SALE_KINDS).default("COUNTER"),
    channel: z.enum(SALE_CHANNELS).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(255).nullable().optional(),
    discountAmount: z.coerce.number().nonnegative().optional(),
    /** Interés / recargo a nivel carrito (no se combina conceptualmente con descuento en UI). */
    surchargeAmount: z.coerce.number().nonnegative().optional(),
    customerId: z.string().uuid().nullable().optional(),
    customerName: z.string().trim().max(160).nullable().optional(),
    notes: z.string().trim().max(255).nullable().optional(),
    allowNegativeStock: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(8).max(64).optional(),
  })
  .superRefine((data, ctx) => {
    const itemsSubtotal = data.items.reduce((sum, item) => {
      // unitPrice puede resolverse en API; validación dura de totales allí.
      return sum + Math.max(0, (item.unitPrice ?? 0) * item.quantity - (item.discountAmount ?? 0));
    }, 0);
    void itemsSubtotal;
    if ((data.discountAmount ?? 0) > 0 && (data.surchargeAmount ?? 0) > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "No se puede aplicar descuento e interés a la vez",
        path: ["surchargeAmount"],
      });
    }
    const payTotal = data.payments.reduce((sum, p) => sum + p.amount, 0);
    if (data.saleKind === "COUNTER") {
      if (payTotal <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "La suma de pagos debe ser mayor a 0",
          path: ["payments"],
        });
      }
    } else {
      if (!data.customerName?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "El pedido requiere nombre de cliente",
          path: ["customerName"],
        });
      }
      if (!data.channel) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "El pedido requiere canal (retiro o delivery)",
          path: ["channel"],
        });
      }
      if (data.channel === "DELIVERY" && !data.address?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "El pedido delivery requiere dirección",
          path: ["address"],
        });
      }
    }
    const usesAccount = data.payments.some((p) => p.paymentMethodCode === "ACCOUNT");
    if (usesAccount && !data.customerId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "La venta en cuenta corriente requiere un cliente",
        path: ["customerId"],
      });
    }
  });

/** Cobro adicional / parcial sobre una venta existente. */
export const addSalePaymentSchema = posSalePaymentSchema;

export const updateFulfillmentSchema = z.object({
  status: z.enum(FULFILLMENT_STATUSES),
  note: z.string().trim().max(255).nullable().optional(),
});

/** Edita datos de un pedido OPEN (no cambia ítems ni cobros). */
export const updateSaleDetailsSchema = z
  .object({
    channel: z.enum(SALE_CHANNELS).optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(255).nullable().optional(),
    customerId: z.string().uuid().nullable().optional(),
    customerName: z.string().trim().max(160).nullable().optional(),
    notes: z.string().trim().max(255).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.channel === "DELIVERY" && data.address !== undefined && !data.address?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "El pedido delivery requiere dirección",
        path: ["address"],
      });
    }
    if (data.customerName !== undefined && !data.customerName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "El pedido requiere nombre de cliente",
        path: ["customerName"],
      });
    }
  });

export const voidPosSaleSchema = z.object({
  reason: z.string().trim().min(3).max(255),
});

/** Anula un cobro puntual (parcial o total) para corregir errores. */
export const voidSalePaymentSchema = z.object({
  reason: z.string().trim().min(3).max(255).optional(),
});

export type CreatePosSaleInput = z.infer<typeof createPosSaleSchema>;
export type VoidPosSaleInput = z.infer<typeof voidPosSaleSchema>;
export type VoidSalePaymentInput = z.infer<typeof voidSalePaymentSchema>;
export type PosSaleItemInput = z.infer<typeof posSaleItemSchema>;
export type PosSalePaymentInput = z.infer<typeof posSalePaymentSchema>;
export type AddSalePaymentInput = z.infer<typeof addSalePaymentSchema>;
export type UpdateFulfillmentInput = z.infer<typeof updateFulfillmentSchema>;
export type UpdateSaleDetailsInput = z.infer<typeof updateSaleDetailsSchema>;
