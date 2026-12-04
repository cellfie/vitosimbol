import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";

// Precedencia: variables reales del proceso > apps/api/.env > .env raíz.
loadDotenv({ path: resolve(process.cwd(), ".env") });
loadDotenv({ path: resolve(process.cwd(), "../../.env") });

function resolveMysqlBin(): string {
  const candidates = [
    process.env.MYSQL_BIN,
    "C:\\xampp\\mysql\\bin\\mysql.exe",
    "C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin\\mysql.exe",
    "mysql",
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (candidate === "mysql" || existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    "No se encontró el cliente mysql. Definí MYSQL_BIN en .env con la ruta completa.",
  );
}

function createDatabase(dbName: string) {
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
    throw new Error("DB_NAME solo puede contener letras, números y guion bajo.");
  }

  const mysqlBin = resolveMysqlBin();
  const host = process.env.DB_HOST ?? "127.0.0.1";
  const port = process.env.DB_PORT ?? "3306";
  const user = process.env.DB_USER ?? "root";
  const password = process.env.DB_PASSWORD ?? "";

  // La contraseña va por variable de entorno (no por argv, que es visible en la lista de procesos).
  const result = spawnSync(mysqlBin, ["-h", host, "-P", port, "-u", user], {
    input: `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
    encoding: "utf8",
    shell: false,
    env: password ? { ...process.env, MYSQL_PWD: password } : process.env,
  });

  if (result.status !== 0) {
    console.error(result.stderr || result.stdout);
    throw new Error("No se pudo crear la base de datos");
  }
}

/** Comandos fijos (sin entrada del usuario): se pasan como una sola cadena al shell. */
function runPnpm(command: string) {
  const result = spawnSync(`pnpm ${command}`, { stdio: "inherit", shell: true, env: process.env });
  if (result.status !== 0) {
    throw new Error(`Falló: pnpm ${command}`);
  }
}

function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "db:setup es solo para desarrollo local. En producción el arranque ya aplica migraciones y seed.",
    );
  }

  const dbName = process.env.DB_NAME ?? "cabana_el_simbol";

  console.info(`> Creando base "${dbName}" (si no existe)`);
  createDatabase(dbName);

  // Mismo camino que producción: migraciones de Prisma + seed idempotente.
  console.info("> Aplicando migraciones de Prisma");
  runPnpm("exec prisma migrate deploy");

  console.info("> Cargando datos iniciales (seed)");
  runPnpm("exec tsx prisma/seed.ts");

  console.info(
    "Listo. Si definiste ADMIN_NAME/ADMIN_USERNAME/ADMIN_PASSWORD el admin ya fue creado; si no, ejecutá: pnpm create-admin",
  );
}

main();
