import { z } from "zod";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  timestamp: z.string().datetime(),
});

export const readyResponseSchema = z.object({
  status: z.enum(["ready", "degraded"]),
  database: z.enum(["up", "down"]),
  timestamp: z.string().datetime(),
  details: z.string().optional(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ReadyResponse = z.infer<typeof readyResponseSchema>;
