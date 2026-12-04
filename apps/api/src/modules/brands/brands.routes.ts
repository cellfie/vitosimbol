import { Router } from "express";
import { listBrands } from "./brands.service.js";

export const brandsRouter = Router();

brandsRouter.get("/", async (_req, res, next) => {
  try {
    const brands = await listBrands();
    res.json({ data: brands });
  } catch (error) {
    next(error);
  }
});
