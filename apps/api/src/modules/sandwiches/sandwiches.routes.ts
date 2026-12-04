import { Router } from "express";
import {
  createSandwichRecipeSchema,
  sandwichCostPreviewSchema,
  updateSandwichRecipeSchema,
} from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { hasPermission } from "../../services/permissions.service.js";
import {
  createRecipe,
  getRecipe,
  listRecipes,
  previewSandwichCost,
  recalculateRecipe,
  removeRecipe,
  serializeRecipe,
  serializeRecipes,
  updateRecipe,
} from "./sandwiches.service.js";

export const sandwichesRouter = Router();

sandwichesRouter.use(requireAuth);

sandwichesRouter.post(
  "/cost-preview",
  requirePermission("sandwiches:view"),
  async (req, res, next) => {
    try {
      const input = sandwichCostPreviewSchema.parse(req.body);
      const includeSensitive = hasPermission(req.authUser, "products:sensitive");
      const data = await previewSandwichCost(input, includeSensitive);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  },
);

sandwichesRouter.get("/recipes", requirePermission("sandwiches:view"), async (req, res, next) => {
  try {
    const pageRaw = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : undefined;
    const statusRaw = typeof req.query.status === "string" ? req.query.status : undefined;
    const status =
      statusRaw === "active" || statusRaw === "inactive" || statusRaw === "all"
        ? statusRaw
        : undefined;
    const sortByRaw = typeof req.query.sortBy === "string" ? req.query.sortBy : undefined;
    const sortBy =
      sortByRaw === "name" || sortByRaw === "finalPrice" ? sortByRaw : undefined;
    const sortDirRaw = typeof req.query.sortDir === "string" ? req.query.sortDir : undefined;
    const sortDir = sortDirRaw === "asc" || sortDirRaw === "desc" ? sortDirRaw : undefined;

    const result = await listRecipes({
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      includeInactive: req.query.includeInactive === "true",
      status,
      page: Number.isFinite(pageRaw) ? pageRaw : undefined,
      limit: Number.isFinite(limitRaw) ? limitRaw : undefined,
      sortBy,
      sortDir,
    });
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    res.json({
      data: serializeRecipes(result.recipes, includeSensitive),
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
});

sandwichesRouter.get(
  "/recipes/:id",
  requirePermission("sandwiches:view"),
  async (req, res, next) => {
    try {
      const id = req.params.id!;
      const recipe = await getRecipe(id);
      const includeSensitive = hasPermission(req.authUser, "products:sensitive");
      res.json({ data: serializeRecipe(recipe, includeSensitive) });
    } catch (error) {
      next(error);
    }
  },
);

sandwichesRouter.post(
  "/recipes",
  requirePermission("sandwiches:create"),
  async (req, res, next) => {
    try {
      const input = createSandwichRecipeSchema.parse(req.body);
      const recipe = await createRecipe(input, req.authUser!.id, req.ip);
      const includeSensitive = hasPermission(req.authUser, "products:sensitive");
      res.status(201).json({ data: serializeRecipe(recipe, includeSensitive) });
    } catch (error) {
      next(error);
    }
  },
);

sandwichesRouter.patch(
  "/recipes/:id",
  requirePermission("sandwiches:edit"),
  async (req, res, next) => {
    try {
      const id = req.params.id!;
      const input = updateSandwichRecipeSchema.parse(req.body);
      const recipe = await updateRecipe(id, input, req.authUser!.id, req.ip);
      const includeSensitive = hasPermission(req.authUser, "products:sensitive");
      res.json({ data: serializeRecipe(recipe, includeSensitive) });
    } catch (error) {
      next(error);
    }
  },
);

sandwichesRouter.post(
  "/recipes/:id/recalculate",
  requirePermission("sandwiches:edit"),
  async (req, res, next) => {
    try {
      const id = req.params.id!;
      const recipe = await recalculateRecipe(id, req.authUser!.id, req.ip);
      const includeSensitive = hasPermission(req.authUser, "products:sensitive");
      res.json({ data: serializeRecipe(recipe, includeSensitive) });
    } catch (error) {
      next(error);
    }
  },
);

sandwichesRouter.delete(
  "/recipes/:id",
  requirePermission("sandwiches:edit"),
  async (req, res, next) => {
    try {
      const id = req.params.id!;
      const result = await removeRecipe(id, req.authUser!.id, req.ip);
      const includeSensitive = hasPermission(req.authUser, "products:sensitive");
      res.json({
        data: {
          action: result.action,
          recipe: result.recipe
            ? serializeRecipe(result.recipe, includeSensitive)
            : null,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);
