import { z } from "zod";
import { WHATSAPP_TEMPLATE_CODES } from "../constants/settings.js";

export const composeWhatsappSchema = z.object({
  phone: z.string().trim().min(6).max(40).optional(),
  templateCode: z.enum(WHATSAPP_TEMPLATE_CODES).optional(),
});

export type ComposeWhatsappInput = z.infer<typeof composeWhatsappSchema>;

export const whatsappComposeResponseSchema = z.object({
  templateCode: z.enum(WHATSAPP_TEMPLATE_CODES),
  templateName: z.string(),
  phone: z.string().nullable(),
  phoneDigits: z.string().nullable(),
  message: z.string(),
  waUrl: z.string().nullable(),
  missingPhone: z.boolean(),
});

export type WhatsappComposeResponse = z.infer<typeof whatsappComposeResponseSchema>;
