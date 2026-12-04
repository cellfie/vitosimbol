import { Router } from "express";
import { createCategorySchema, updateCategorySchema } from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { createCategory, listCategories, updateCategory } from "./categories.service.js";

export const categoriesRouter = Router();

categoriesRouter.use(requireAuth);

categoriesRouter.get("/", requirePermission("products:view"), async (req, res, next) => {
  try {
    const brandId = typeof req.query.brandId === "string" ? req.query.brandId : undefined;
    const categories = await listCategories(brandId);
    res.json({ data: categories });
  } catch (error) {
    next(error);
  }
});

categoriesRouter.post("/", requirePermission("products:create"), async (req, res, next) => {
  try {
    const input = createCategorySchema.parse(req.body);
    const category = await createCategory(input, req.authUser!.id, req.ip);
    res.status(201).json({ data: category });
  } catch (error) {
    next(error);
  }
});

categoriesRouter.patch("/:id", requirePermission("products:edit"), async (req, res, next) => {
  try {
    const input = updateCategorySchema.parse(req.body);
    const category = await updateCategory(String(req.params.id), input, req.authUser!.id, req.ip);
    res.json({ data: category });
  } catch (error) {
    next(error);
  }
});
