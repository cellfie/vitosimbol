import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { PrismaClient } from "@prisma/client";

loadDotenv({ path: resolve(process.cwd(), ".env") });
loadDotenv({ path: resolve(process.cwd(), "../../.env") });

const prisma = new PrismaClient();

async function main() {
  await prisma.$queryRaw`SELECT 1`;

  const tables = await prisma.$queryRaw<{ table_name: string }[]>`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = DATABASE()
    ORDER BY table_name
  `;

  const brands = await prisma.brand.findMany({ orderBy: { code: "asc" } });
  const roles = await prisma.role.findMany({ orderBy: { code: "asc" } });
  const permissions = await prisma.permission.count();
  const users = await prisma.user.count();
  const units = await prisma.unit.count();
  const categories = await prisma.category.count();
  const products = await prisma.product.count();
  const balances = await prisma.inventoryBalance.count();
  const movements = await prisma.inventoryMovement.count();
  const sandwichRecipes = await prisma.sandwichRecipe.count();
  const admins = await prisma.user.count({ where: { role: { code: "ADMIN" }, isActive: true } });
  const paymentMethods = await prisma.paymentMethod.count();
  const sales = await prisma.sale.count();
  const cashShifts = await prisma.cashShift.count();
  const cashCounts = await prisma.cashCount.count();
  const customers = await prisma.customer.count();
  const customerLedger = await prisma.customerLedger.count();
  const suppliers = await prisma.supplier.count();
  const purchases = await prisma.purchase.count();
  const meta = await prisma.systemMeta.findMany({ orderBy: { key: "asc" } });

  console.info("Conexión OK");
  console.info(
    "Tablas:",
    tables.map((t) => t.table_name ?? (t as { TABLE_NAME?: string }).TABLE_NAME).join(", "),
  );
  console.info(
    "Marcas:",
    brands.map((b) => `${b.code}=${b.name}`).join(", ") || "(ninguna)",
  );
  console.info(
    "Roles:",
    roles.map((r) => r.code).join(", ") || "(ninguno)",
  );
  console.info(`Permisos: ${permissions}`);
  console.info(`Usuarios: ${users}`);
  console.info(`Unidades: ${units}`);
  console.info(`Categorías: ${categories}`);
  console.info(`Productos: ${products}`);
  console.info(`Saldos inventario: ${balances}`);
  console.info(`Movimientos inventario: ${movements}`);
  console.info(`Recetas sándwich: ${sandwichRecipes}`);
  console.info(`Administradores activos: ${admins}`);
  console.info(`Medios de pago: ${paymentMethods}`);
  console.info(`Ventas: ${sales}`);
  console.info(`Turnos de caja: ${cashShifts}`);
  console.info(`Arqueos de caja: ${cashCounts}`);
  console.info(`Clientes: ${customers}`);
  console.info(`Movimientos CC: ${customerLedger}`);
  console.info(`Proveedores: ${suppliers}`);
  console.info(`Compras: ${purchases}`);
  console.info(
    "System meta:",
    meta.map((m) => `${m.key}=${m.value}`).join(", ") || "(ninguna)",
  );

  if (brands.length < 2) {
    throw new Error("Se esperaban al menos 2 marcas (SIMBOL y VITO)");
  }
  if (roles.length < 2) {
    throw new Error("Se esperaban roles ADMIN y EMPLOYEE");
  }
  if (permissions < 10) {
    throw new Error("Catálogo de permisos incompleto. Ejecutá pnpm db:seed");
  }
  if (units < 6) {
    throw new Error("Unidades incompletas. Ejecutá pnpm db:seed");
  }
  if (categories < 1) {
    throw new Error("Categorías base ausentes. Ejecutá pnpm db:seed");
  }

  if (admins < 1) {
    throw new Error(
      "No hay administradores activos. Definí ADMIN_NAME/ADMIN_USERNAME/ADMIN_PASSWORD y reiniciá, o ejecutá pnpm create-admin",
    );
  }

  console.info("Verificación completada correctamente.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
