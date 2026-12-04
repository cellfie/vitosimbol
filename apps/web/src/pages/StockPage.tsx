import { Navigate, Outlet } from "react-router-dom";
import { ProductsSection } from "@/pages/ProductsPage";
import { SandwichesSection } from "@/pages/SandwichesPage";
import { useAuthStore } from "@/stores/auth-store";

export function StockPage() {
  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <Outlet />
    </div>
  );
}

export function StockIndexRedirect() {
  const canProducts = useAuthStore((s) => s.hasPermission("products:view"));
  const canSandwiches = useAuthStore((s) => s.hasPermission("sandwiches:view"));

  if (canProducts) return <Navigate to="/stock/products" replace />;
  if (canSandwiches) return <Navigate to="/stock/sandwiches" replace />;
  return <Navigate to="/" replace />;
}

export function StockProductsPanel() {
  const canProducts = useAuthStore((s) => s.hasPermission("products:view"));
  if (!canProducts) {
    return (
      <div className="flex h-full min-h-0 items-start overflow-auto">
        <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          No tenés permiso para ver productos.
        </div>
      </div>
    );
  }
  return <ProductsSection />;
}

export function StockSandwichesPanel() {
  const canSandwiches = useAuthStore((s) => s.hasPermission("sandwiches:view"));
  if (!canSandwiches) {
    return (
      <div className="flex h-full min-h-0 items-start overflow-auto">
        <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          No tenés permiso para ver sándwiches.
        </div>
      </div>
    );
  }
  return <SandwichesSection />;
}
