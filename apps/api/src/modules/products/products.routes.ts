import { Router } from "express";
import { createProductSchema, updateProductSchema } from "@cabana/shared";
import { requireAuth, requirePermission } from "../../middlewares/auth.js";
import { hasPermission } from "../../services/permissions.service.js";
import {
  createProduct,
  findProductByBarcode,
  getProductById,
  listProducts,
  updateProduct,
} from "./products.service.js";

export const productsRouter = Router();

productsRouter.use(requireAuth);

productsRouter.get("/", requirePermission("products:view"), async (req, res, next) => {
  try {
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    const pageRaw = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : undefined;
    const minSale =
      typeof req.query.minSalePrice === "string" ? Number(req.query.minSalePrice) : undefined;
    const maxSale =
      typeof req.query.maxSalePrice === "string" ? Number(req.query.maxSalePrice) : undefined;
    const statusRaw = typeof req.query.status === "string" ? req.query.status : undefined;
    const status =
      statusRaw === "active" || statusRaw === "inactive" || statusRaw === "all"
        ? statusRaw
        : undefined;
    const sortByRaw = typeof req.query.sortBy === "string" ? req.query.sortBy : undefined;
    const sortBy =
      sortByRaw === "name" || sortByRaw === "salePrice" || sortByRaw === "brand"
        ? sortByRaw
        : undefined;
    const sortDirRaw = typeof req.query.sortDir === "string" ? req.query.sortDir : undefined;
    const sortDir = sortDirRaw === "asc" || sortDirRaw === "desc" ? sortDirRaw : undefined;

    const result = await listProducts(
      {
        brandId: typeof req.query.brandId === "string" ? req.query.brandId : undefined,
        categoryId: typeof req.query.categoryId === "string" ? req.query.categoryId : undefined,
        q: typeof req.query.q === "string" ? req.query.q : undefined,
        includeInactive: req.query.includeInactive === "true",
        status,
        page: Number.isFinite(pageRaw) ? pageRaw : undefined,
        limit: Number.isFinite(limitRaw) ? limitRaw : undefined,
        sortBy,
        sortDir,
        minSalePrice: Number.isFinite(minSale) ? minSale : undefined,
        maxSalePrice: Number.isFinite(maxSale) ? maxSale : undefined,
      },
      includeSensitive,
    );
    res.json(result);
  } catch (error) {
    next(error);
  }
});

productsRouter.get("/by-barcode/:code", requirePermission("products:view"), async (req, res, next) => {
  try {
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    const product = await findProductByBarcode(String(req.params.code), includeSensitive);
    res.json({ data: product });
  } catch (error) {
    next(error);
  }
});

productsRouter.get("/:id", requirePermission("products:view"), async (req, res, next) => {
  try {
    const includeSensitive = hasPermission(req.authUser, "products:sensitive");
    const product = await getProductById(String(req.params.id), includeSensitive);
    res.json({ data: product });
  } catch (error) {
    next(error);
  }
});

productsRouter.post("/", requirePermission("products:create"), async (req, res, next) => {
  try {
    const input = createProductSchema.parse(req.body);
    const product = await createProduct(
      input,
      req.authUser!.id,
      req.ip,
      hasPermission(req.authUser, "products:sensitive"),
    );
    res.status(201).json({ data: product });
  } catch (error) {
    next(error);
  }
});

productsRouter.patch("/:id", requirePermission("products:edit"), async (req, res, next) => {
  try {
    const input = updateProductSchema.parse(req.body);
    if (!hasPermission(req.authUser, "products:sensitive")) {
      // Sin acceso a costos no se puede modificar el costo (la UI tampoco lo muestra).
      delete (input as { costPrice?: number }).costPrice;
    }
    const product = await updateProduct(
      String(req.params.id),
      input,
      req.authUser!.id,
      req.ip,
      hasPermission(req.authUser, "products:sensitive"),
    );
    res.json({ data: product });
  } catch (error) {
    next(error);
  }
});
