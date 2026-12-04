/**
 * Corrige productos dualMode cuya unidad base no es KG.
 * Uso: pnpm --filter @cabana/api exec tsx scripts/fix-dual-base-unit-kg.ts
 */
import { prisma } from "../src/config/prisma.js";

async function main() {
  const kg = await prisma.unit.findFirst({
    where: { code: "KG", isActive: true },
    select: { id: true, symbol: true },
  });
  if (!kg) {
    throw new Error("No existe la unidad KG activa");
  }

  const duals = await prisma.product.findMany({
    where: { dualMode: true, NOT: { baseUnitId: kg.id } },
    select: {
      id: true,
      name: true,
      baseUnit: { select: { code: true, symbol: true } },
    },
  });

  if (duals.length === 0) {
    console.log("OK: todos los duales ya usan kg.");
    return;
  }

  const result = await prisma.product.updateMany({
    where: { dualMode: true, NOT: { baseUnitId: kg.id } },
    data: { baseUnitId: kg.id },
  });

  console.log(
    `Actualizados ${result.count} producto(s) dual a unidad kg:`,
    duals.map((p) => `${p.name} (${p.baseUnit.code})`).join(", "),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
