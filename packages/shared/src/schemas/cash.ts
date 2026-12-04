import { z } from "zod";
import { MANUAL_CASH_MOVEMENT_TYPES } from "../constants/cash.js";

export const openCashShiftSchema = z.object({
  openingFloat: z.coerce.number().nonnegative("El fondo no puede ser negativo"),
  notes: z.string().trim().max(255).nullable().optional(),
});

export const createCashMovementSchema = z.object({
  type: z.enum(MANUAL_CASH_MOVEMENT_TYPES),
  amount: z.coerce.number().positive("El monto debe ser mayor a 0"),
  reason: z.string().trim().min(3).max(255),
});

export const cashCountSchema = z.object({
  countedCash: z.coerce.number().nonnegative("El conteo no puede ser negativo"),
  notes: z.string().trim().max(255).nullable().optional(),
});

export const closeCashShiftSchema = z.object({
  countedCash: z.coerce.number().nonnegative("El efectivo contado no puede ser negativo"),
  /** Saldo virtual verificado (transferencias, QR, tarjetas, etc.). */
  countedDigital: z.coerce
    .number()
    .nonnegative("El saldo virtual no puede ser negativo"),
  notes: z.string().trim().max(255).nullable().optional(),
});

export type OpenCashShiftInput = z.infer<typeof openCashShiftSchema>;
export type CreateCashMovementInput = z.infer<typeof createCashMovementSchema>;
export type CashCountInput = z.infer<typeof cashCountSchema>;
export type CloseCashShiftInput = z.infer<typeof closeCashShiftSchema>;
