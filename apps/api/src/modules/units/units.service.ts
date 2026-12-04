import { prisma } from "../../config/prisma.js";

export async function listUnits(includeInactive = false) {
  return prisma.unit.findMany({
    where: includeInactive ? undefined : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}
