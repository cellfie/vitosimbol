import { Router } from "express";
import { prisma } from "../../config/prisma.js";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";

export const auditRouter = Router();

auditRouter.use(requireAuth, requirePermission("audit:view"));

auditRouter.get("/", async (req, res, next) => {
  try {
    const take = Math.min(Number(req.query.limit ?? 50), 200);
    const logs = await prisma.auditLog.findMany({
      take,
      orderBy: { createdAt: "desc" },
      include: {
        actor: {
          select: { id: true, username: true, fullName: true },
        },
      },
    });
    res.json({ data: logs });
  } catch (error) {
    next(error);
  }
});
