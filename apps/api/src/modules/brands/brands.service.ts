import { prisma } from "../../config/prisma.js";

export async function listBrands() {
  return prisma.brand.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      tagline: true,
      isActive: true,
    },
  });
}
