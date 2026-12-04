import { Router } from "express";
import { attachSession, requireAuth, requireCsrf, requirePermission } from "../middlewares/auth.js";
import { authRouter } from "../modules/auth/auth.routes.js";
import { auditRouter } from "../modules/audit/audit.routes.js";
import { brandsRouter } from "../modules/brands/brands.routes.js";
import { cashRouter } from "../modules/cash/cash.routes.js";
import { categoriesRouter } from "../modules/categories/categories.routes.js";
import { customersRouter } from "../modules/customers/customers.routes.js";
import { inventoryRouter } from "../modules/inventory/inventory.routes.js";
import { posRouter } from "../modules/pos/pos.routes.js";
import { productsRouter } from "../modules/products/products.routes.js";
import {
  purchasesRouter,
  suppliersRouter,
} from "../modules/purchases/purchases.routes.js";
import { permissionsRouter } from "../modules/permissions/permissions.routes.js";
import { reportsRouter } from "../modules/reports/reports.routes.js";
import { settingsRouter } from "../modules/settings/settings.routes.js";
import { sandwichesRouter } from "../modules/sandwiches/sandwiches.routes.js";
import { unitsRouter } from "../modules/units/units.routes.js";
import { usersRouter } from "../modules/users/users.routes.js";
import { healthRouter } from "./health.js";

export const apiRouter = Router();

apiRouter.use(attachSession);
apiRouter.use(requireCsrf);

apiRouter.use(healthRouter);
apiRouter.use("/auth", authRouter);
apiRouter.use("/users", usersRouter);
apiRouter.use("/permissions", permissionsRouter);
apiRouter.use("/audit", auditRouter);
apiRouter.use("/units", unitsRouter);
apiRouter.use("/categories", categoriesRouter);
apiRouter.use("/products", productsRouter);
apiRouter.use("/inventory", inventoryRouter);
apiRouter.use("/sandwiches", sandwichesRouter);
apiRouter.use("/pos", posRouter);
apiRouter.use("/cash", cashRouter);
apiRouter.use("/customers", customersRouter);
apiRouter.use("/suppliers", suppliersRouter);
apiRouter.use("/purchases", purchasesRouter);
apiRouter.use("/reports", reportsRouter);
apiRouter.use("/settings", settingsRouter);

apiRouter.use("/brands", requireAuth, requirePermission("brands:view"), brandsRouter);
