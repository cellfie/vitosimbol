import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { AppShell } from "@/layouts/AppShell";
import { HomePage } from "@/pages/HomePage";
import { LoginPage } from "@/pages/LoginPage";
import { useAuthStore } from "@/stores/auth-store";

// Los módulos pesados se descargan bajo demanda (el <Suspense> vive en AppShell).
const CashPage = lazy(() => import("@/pages/CashPage").then((m) => ({ default: m.CashPage })));
const CustomersPage = lazy(() =>
  import("@/pages/CustomersPage").then((m) => ({ default: m.CustomersPage })),
);
const PosPage = lazy(() => import("@/pages/PosPage").then((m) => ({ default: m.PosPage })));
const PurchasesPage = lazy(() =>
  import("@/pages/PurchasesPage").then((m) => ({ default: m.PurchasesPage })),
);
const ReportsPage = lazy(() =>
  import("@/pages/ReportsPage").then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const StockPage = lazy(() => import("@/pages/StockPage").then((m) => ({ default: m.StockPage })));
const StockIndexRedirect = lazy(() =>
  import("@/pages/StockPage").then((m) => ({ default: m.StockIndexRedirect })),
);
const StockProductsPanel = lazy(() =>
  import("@/pages/StockPage").then((m) => ({ default: m.StockProductsPanel })),
);
const StockSandwichesPanel = lazy(() =>
  import("@/pages/StockPage").then((m) => ({ default: m.StockSandwichesPanel })),
);

function PosGate() {
  return (
    <RequirePermission
      permission="pos:view"
      fallback={
        <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
          No tenés permiso para acceder a Venta.
        </div>
      }
    >
      <PosPage />
    </RequirePermission>
  );
}

function CashGate() {
  return (
    <RequirePermission
      permission="cash:view"
      fallback={
        <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
          No tenés permiso para ver caja.
        </div>
      }
    >
      <CashPage />
    </RequirePermission>
  );
}

function CustomersGate() {
  return (
    <RequirePermission
      permission="customers:view"
      fallback={
        <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
          No tenés permiso para ver clientes.
        </div>
      }
    >
      <CustomersPage />
    </RequirePermission>
  );
}

function PurchasesGate() {
  return (
    <RequirePermission
      permission="purchases:view"
      fallback={
        <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
          No tenés permiso para ver compras.
        </div>
      }
    >
      <PurchasesPage />
    </RequirePermission>
  );
}

function ReportsGate() {
  return (
    <RequirePermission
      permission="reports:view"
      fallback={
        <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
          No tenés permiso para ver reportes.
        </div>
      }
    >
      <ReportsPage />
    </RequirePermission>
  );
}

function StockGate() {
  const canProducts = useAuthStore((s) => s.hasPermission("products:view"));
  const canSandwiches = useAuthStore((s) => s.hasPermission("sandwiches:view"));

  if (!canProducts && !canSandwiches) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        No tenés permiso para ver el stock.
      </div>
    );
  }

  return <StockPage />;
}

function SettingsGate() {
  const canSettings = useAuthStore((s) => s.hasPermission("settings:view"));
  const canUsers = useAuthStore((s) => s.hasPermission("users:view"));
  const canPermissions = useAuthStore((s) => s.hasPermission("users:authorize"));
  const canAudit = useAuthStore((s) => s.hasPermission("audit:view"));
  const canCategories = useAuthStore((s) => s.hasPermission("products:view"));

  if (!canSettings && !canUsers && !canPermissions && !canAudit && !canCategories) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        No tenés permiso para ver configuración.
      </div>
    );
  }

  return <SettingsPage />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<HomePage />} />
          <Route path="pos" element={<PosGate />} />
          <Route path="cash" element={<CashGate />} />
          <Route path="customers" element={<CustomersGate />} />
          <Route path="orders" element={<Navigate to="/pos?tab=orders" replace />} />
          <Route path="purchases" element={<PurchasesGate />} />
          <Route path="stock" element={<StockGate />}>
            <Route index element={<StockIndexRedirect />} />
            <Route path="products" element={<StockProductsPanel />} />
            <Route path="sandwiches" element={<StockSandwichesPanel />} />
          </Route>
          <Route
            path="products"
            element={<Navigate to="/stock/products" replace />}
          />
          <Route
            path="sandwiches"
            element={<Navigate to="/stock/sandwiches" replace />}
          />
          <Route
            path="inventory"
            element={<Navigate to="/stock/products" replace />}
          />
          <Route path="reports" element={<ReportsGate />} />
          <Route path="settings" element={<SettingsGate />} />
          <Route
            path="users"
            element={<Navigate to="/settings?tab=users" replace />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
