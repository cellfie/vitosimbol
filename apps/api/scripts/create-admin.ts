import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { ROLE_CODES, usernameSchema } from "@cabana/shared";
import { hashPassword } from "../src/utils/crypto.js";

// Las variables reales del proceso (p. ej. DATABASE_URL de producción) tienen prioridad.
loadDotenv({ path: resolve(process.cwd(), ".env") });
loadDotenv({ path: resolve(process.cwd(), "../../.env") });

const prisma = new PrismaClient();

async function ask(rl: ReturnType<typeof createInterface>, question: string, fallback?: string) {
  const value = (await rl.question(question)).trim();
  return value || fallback || "";
}

async function main() {
  const envUsername = process.env.ADMIN_USERNAME?.trim();
  const envPassword = process.env.ADMIN_PASSWORD?.trim();
  const envName = process.env.ADMIN_NAME?.trim();

  let username = envUsername ?? "";
  let password = envPassword ?? "";
  let fullName = envName ?? "";

  if (!username || !password || !fullName) {
    const rl = createInterface({ input, output });
    try {
      fullName = fullName || (await ask(rl, "Nombre completo del admin: "));
      username = username || (await ask(rl, "Usuario del admin: "));
      password = password || (await ask(rl, "Contraseña (mín. 8): "));
    } finally {
      rl.close();
    }
  }

  username = username.toLowerCase();
  const parsedUsername = usernameSchema.safeParse(username);
  if (!fullName || !parsedUsername.success || password.length < 8) {
    throw new Error(
      "Datos inválidos. Nombre, usuario (3-32, sin espacios) y contraseña (mín. 8) son obligatorios.",
    );
  }

  const role = await prisma.role.findUnique({ where: { code: ROLE_CODES.ADMIN } });
  if (!role) {
    throw new Error("Rol ADMIN no encontrado. Ejecutá primero pnpm db:seed.");
  }

  const passwordHash = await hashPassword(password);
  const existing = await prisma.user.findUnique({ where: { username } });

  if (existing) {
    await prisma.user.update({
      where: { username },
      data: {
        fullName,
        passwordHash,
        roleId: role.id,
        isActive: true,
      },
    });
    console.info(`Admin actualizado: ${username}`);
  } else {
    await prisma.user.create({
      data: {
        id: randomUUID(),
        username,
        fullName,
        passwordHash,
        roleId: role.id,
        isActive: true,
      },
    });
    console.info(`Admin creado: ${username}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
