import { config as loadDotenv } from "dotenv";
import { resolve } from "node:path";
import { z } from "zod";

const rootEnv = resolve(process.cwd(), "../../.env");
const localEnv = resolve(process.cwd(), ".env");

// Precedencia: variables reales del proceso (Railway) > apps/api/.env > .env raíz.
loadDotenv({ path: localEnv });
loadDotenv({ path: rootEnv });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Railway/Render/Heroku inyectan PORT. En producción PORT tiene prioridad; en local, API_PORT.
  PORT: z.coerce.number().int().positive().optional(),
  API_PORT: z.coerce.number().int().positive().optional(),
  API_HOST: z.string().default("0.0.0.0"),
  /**
   * Origen(es) permitidos para CORS, separados por coma.
   * Ej.: https://vitosimbol.site,https://www.vitosimbol.site
   */
  WEB_ORIGIN: z.string().min(1).default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1),
  /** TTL por defecto de la sesión (la Configuración del negocio puede sobrescribirlo). */
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
  BUSINESS_TIMEZONE: z.string().default("America/Argentina/Tucuman"),
  BUSINESS_CURRENCY: z.string().default("ARS"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  throw new Error("Invalid environment configuration");
}

const data = parsed.data;

const webOrigins = data.WEB_ORIGIN.split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

for (const origin of webOrigins) {
  try {
    const url = new URL(origin);
    if (data.NODE_ENV === "production" && url.protocol !== "https:") {
      throw new Error(`WEB_ORIGIN debe usar https en producción (${origin})`);
    }
  } catch (error) {
    console.error("Invalid WEB_ORIGIN:", origin);
    throw error instanceof Error ? error : new Error("Invalid WEB_ORIGIN");
  }
}

export const env = {
  ...data,
  // En producción manda PORT (lo inyecta la plataforma); en local, API_PORT.
  API_PORT:
    data.NODE_ENV === "production"
      ? (data.PORT ?? data.API_PORT ?? 4000)
      : (data.API_PORT ?? data.PORT ?? 4000),
  webOrigins,
};

export const sessionTtlMs = env.SESSION_TTL_HOURS * 60 * 60 * 1000;
