import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";

const app = createApp();

const server = app.listen(env.API_PORT, env.API_HOST, () => {
  console.info(`API listening on http://${env.API_HOST}:${env.API_PORT}`);
  console.info(`CORS origins: ${env.webOrigins.join(", ")}`);
});

function shutdown(signal: string) {
  console.info(`${signal} recibido, cerrando servidor...`);
  server.close(async () => {
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
