/**
 * Confirma cobros PENDING antiguos y recalcula paymentStatus de las ventas.
 * Uso: pnpm --filter @cabana/api exec tsx scripts/confirm-pending-payments.ts
 */
import { prisma } from "../src/config/prisma.js";

function roundMoney(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

async function main() {
  // Script de migración puntual: modifica datos de forma global.
  if (process.env.NODE_ENV === "production" && !process.argv.includes("--yes")) {
    throw new Error(
      "Este script modifica datos en bloque. En producción ejecutalo con --yes después de hacer un backup.",
    );
  }

  const updated = await prisma.salePayment.updateMany({
    where: { status: "PENDING" },
    data: { status: "CONFIRMED" },
  });
  console.log(`Cobros PENDING → CONFIRMED: ${updated.count}`);

  await prisma.paymentMethod.updateMany({
    data: { requiresConfirmation: false },
  });
  console.log("Medios de pago: requiresConfirmation = false");

  const sales = await prisma.sale.findMany({
    where: { status: { not: "VOIDED" } },
    include: { payments: true },
  });

  let fixed = 0;
  for (const sale of sales) {
    const paid = roundMoney(
      sale.payments
        .filter((p) => p.status === "CONFIRMED")
        .reduce((s, p) => s + Number(p.amount), 0),
    );
    const total = Number(sale.total);
    let paymentStatus = "UNPAID";
    if (paid + 0.009 >= total) paymentStatus = "PAID";
    else if (paid > 0.009) paymentStatus = "PARTIAL";
    if (sale.paymentStatus !== paymentStatus) {
      await prisma.sale.update({
        where: { id: sale.id },
        data: { paymentStatus },
      });
      fixed += 1;
    }
  }
  console.log(`Ventas con paymentStatus corregido: ${fixed}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
