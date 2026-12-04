import { Router } from "express";
import type { HealthResponse, ReadyResponse } from "@cabana/shared";
import { prisma } from "../config/prisma.js";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  const body: HealthResponse = {
    status: "ok",
    service: "@cabana/api",
    timestamp: new Date().toISOString(),
  };
  res.json(body);
});

healthRouter.get("/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const body: ReadyResponse = {
      status: "ready",
      database: "up",
      timestamp: new Date().toISOString(),
    };
    res.json(body);
  } catch (error) {
    console.error("[ready] database check failed:", error);
    const body: ReadyResponse = {
      status: "degraded",
      database: "down",
      timestamp: new Date().toISOString(),
    };
    res.status(503).json(body);
  }
});
