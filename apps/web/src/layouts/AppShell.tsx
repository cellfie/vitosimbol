import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  ChevronDown,
  Contact,
  Download,
  LayoutDashboard,
  LogOut,
  Package,
  PanelLeft,
  Sandwich,
  Settings,
  ShoppingBag,
  Store,
  Wallet,
  X,
} from "lucide-react";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { Modal } from "@/components/ui/modal";
import { InputDialogHost } from "@/components/ui/input-dialog-host";
import { Toaster } from "@/components/ui/toaster";
import { PwaInstallBanner } from "@/components/pwa/PwaInstallBanner";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { cn } from "@/lib/utils";
import { logout } from "@/services/auth";
import { getOpenCashShift } from "@/services/cash";
import { getOpenShift } from "@/services/pos";
import { useAuthStore } from "@/stores/auth-store";
import { useUiStore } from "@/stores/ui-store";

type NavChild = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  permission: string;
};

type NavItem = {
  to?: string;
  label: string;
  icon: typeof LayoutDashboard;
  permission: string | null;
  anyOfPermissions?: string[];
  children?: NavChild[];
};

const navItems: NavItem[] = [
  { to: "/", label: "Inicio", icon: LayoutDashboard, permission: null },
  { to: "/pos", label: "Ventas", icon: Store, permission: "pos:view" },
  { to: "/cash", label: "Caja", icon: Wallet, permission: "cash:view" },
  { to: "/customers", label: "Clientes", icon: Contact, permission: "customers:view" },
  { to: "/purchases", label: "Compras", icon: ShoppingBag, permission: "purchases:view" },
  {
    label: "Stock",
    icon: Package,
    permission: null,
    anyOfPermissions: ["products:view", "sandwiches:view"],
    children: [
      {
        to: "/stock/products",
        label: "Productos",
        icon: Package,
        permission: "products:view",
      },
      {
        to: "/stock/sandwiches",
        label: "Sándwiches",
        icon: Sandwich,
        permission: "sandwiches:view",
      },
    ],
  },
  { to: "/reports", label: "Reportes", icon: BarChart3, permission: "reports:view" },
  {
    to: "/settings",
    label: "Configuración",
    icon: Settings,
    permission: null,
    anyOfPermissions: [
      "settings:view",
      "users:view",
      "users:authorize",
      "audit:view",
      "products:view",
    ],
  },
];

function canSeeNavItem(
  item: NavItem,
  hasPermission: (code: string) => boolean,
) {
  if (item.anyOfPermissions?.length) {
    return item.anyOfPermissions.some((code) => hasPermission(code));
  }
  if (!item.permission) return true;
  return hasPermission(item.permission);
}

function SidebarNav({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const location = useLocation();
  const stockActive = location.pathname.startsWith("/stock");
  const [stockOpen, setStockOpen] = useState(stockActive);

  useEffect(() => {
    if (stockActive) setStockOpen(true);
  }, [stockActive]);

  return (
    <nav className="space-y-1 p-3">
      {navItems
        .filter((item) => canSeeNavItem(item, hasPermission))
        .map((item) => {
          if (item.children?.length) {
            const visibleChildren = item.children.filter((child) =>
              hasPermission(child.permission),
            );
            if (!visibleChildren.length) return null;

            const groupActive = visibleChildren.some((child) =>
              location.pathname.startsWith(child.to),
            );

            return (
              <div key={item.label} className="space-y-1">
                <button
                  type="button"
                  title={collapsed ? item.label : undefined}
                  onClick={() => setStockOpen((v) => !v)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                    collapsed && "justify-center px-2",
                    groupActive
                      ? "bg-primary/15 font-medium text-primary"
                      : "text-foreground/80 hover:bg-muted",
                  )}
                  aria-expanded={stockOpen}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {!collapsed && (
                    <>
                      <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 shrink-0 transition-transform",
                          stockOpen && "rotate-180",
                        )}
                      />
                    </>
                  )}
                </button>

                {stockOpen && !collapsed && (
                  <div className="ml-3 space-y-0.5 border-l border-border pl-2">
                    {visibleChildren.map((child) => (
                      <NavLink
                        key={child.to}
                        to={child.to}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          cn(
                            "flex items-center gap-2 rounded-md px-2.5 py-2 text-sm transition-colors",
                            isActive
                              ? "bg-primary text-primary-foreground"
                              : "text-foreground/75 hover:bg-muted",
                          )
                        }
                      >
                        <child.icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{child.label}</span>
                      </NavLink>
                    ))}
                  </div>
                )}

                {collapsed &&
                  visibleChildren.map((child) => (
                    <NavLink
                      key={child.to}
                      to={child.to}
                      title={child.label}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          "flex items-center justify-center rounded-md px-2 py-2 text-sm transition-colors",
                          isActive
                            ? "bg-primary text-primary-foreground"
                            : "text-foreground/80 hover:bg-muted",
                        )
                      }
                    >
                      <child.icon className="h-4 w-4 shrink-0" />
                    </NavLink>
                  ))}
              </div>
            );
          }

          if (!item.to) return null;

          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              title={collapsed ? item.label : undefined}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                  collapsed && "justify-center px-2",
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground/80 hover:bg-muted",
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
    </nav>
  );
}

function BrandHeader({
  collapsed,
  trailing,
}: {
  collapsed: boolean;
  trailing?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex h-16 items-center gap-3 border-b border-border px-4",
        collapsed && "justify-center px-2",
      )}
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
        S&V
      </div>
      {!collapsed && (
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-semibold leading-tight">Símbol & Vito</p>
          <p className="truncate text-xs text-muted-foreground">Gestión comercial</p>
        </div>
      )}
      {trailing}
    </div>
  );
}

export function AppShell() {
  const location = useLocation();
  const queryClient = useQueryClient();
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const toggleMobileNav = useUiStore((s) => s.toggleMobileNav);
  const closeMobileNav = useUiStore((s) => s.closeMobileNav);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const isWorkspacePage =
    location.pathname.startsWith("/pos") ||
    location.pathname.startsWith("/cash") ||
    location.pathname.startsWith("/stock") ||
    location.pathname.startsWith("/customers") ||
    location.pathname.startsWith("/purchases") ||
    location.pathname.startsWith("/settings") ||
    location.pathname.startsWith("/reports");
  const {
    installed,
    canPrompt,
    promptInstall,
    resetDismiss,
  } = usePwaInstall();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const canPos = useAuthStore((s) => s.hasPermission("pos:view"));
  const canCash = useAuthStore((s) => s.hasPermission("cash:view"));

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: () => setUser(null),
    onError: () => setUser(null),
  });

  useEffect(() => {
    closeMobileNav();
  }, [location.pathname, closeMobileNav]);

  // Precarga el turno abierto para evitar el destello “abrir caja” en Ventas/Caja.
  useEffect(() => {
    if (canPos) {
      void queryClient.prefetchQuery({
        queryKey: ["pos-shift"],
        queryFn: getOpenShift,
        staleTime: 30_000,
      });
    }
    if (canCash) {
      void queryClient.prefetchQuery({
        queryKey: ["cash-shift"],
        queryFn: getOpenCashShift,
        staleTime: 30_000,
      });
    }
  }, [canPos, canCash, queryClient]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMobileNav();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [mobileNavOpen, closeMobileNav]);

  return (
    <div className="flex min-h-dvh min-w-0">
      <Toaster />
      <InputDialogHost />
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col overflow-y-auto border-r border-border bg-card/80 backdrop-blur-sm transition-[width] duration-200 md:flex",
          collapsed ? "w-[72px]" : "w-64",
        )}
      >
        <BrandHeader collapsed={collapsed} />
        <SidebarNav collapsed={collapsed} />
      </aside>

      <div
        className={cn(
          "fixed inset-0 z-40 md:hidden",
          mobileNavOpen ? "pointer-events-auto" : "pointer-events-none",
        )}
        aria-hidden={!mobileNavOpen}
      >
        <button
          type="button"
          className={cn(
            "absolute inset-0 bg-foreground/40 transition-opacity",
            mobileNavOpen ? "opacity-100" : "opacity-0",
          )}
          aria-label="Cerrar menú"
          onClick={closeMobileNav}
        />
        <aside
          className={cn(
            "absolute inset-y-0 left-0 flex w-[min(18rem,88vw)] flex-col overflow-y-auto border-r border-border bg-card shadow-xl transition-transform duration-200",
            mobileNavOpen ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <BrandHeader
            collapsed={false}
            trailing={
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={closeMobileNav}
                aria-label="Cerrar menú"
              >
                <X className="h-4 w-4" />
              </Button>
            }
          />
          <SidebarNav collapsed={false} onNavigate={closeMobileNav} />
        </aside>
      </div>

      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          isWorkspacePage ? "h-dvh min-h-0 overflow-hidden" : "min-h-dvh",
        )}
      >
        <header
          className="sticky top-0 z-30 shrink-0 border-b border-border bg-card/80 backdrop-blur-sm"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <div className="flex h-16 items-center justify-between gap-3 px-3 sm:px-4">
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden"
              onClick={toggleMobileNav}
              aria-label="Abrir menú"
              aria-expanded={mobileNavOpen}
            >
              <PanelLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="hidden md:inline-flex"
              onClick={toggleSidebar}
              aria-label="Alternar menú"
              aria-pressed={collapsed}
            >
              <PanelLeft className="h-4 w-4" />
            </Button>

            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <div className="hidden min-w-0 text-right sm:block">
                <p className="truncate text-sm font-medium leading-tight">{user?.fullName}</p>
                <p className="truncate text-xs text-muted-foreground">
                  @{user?.username} · {user?.roleName}
                </p>
              </div>
              {!installed && (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-accent/40 text-accent hover:bg-accent/10"
                  onClick={() => {
                    resetDismiss?.();
                    if (canPrompt) {
                      void promptInstall();
                    } else {
                      setInstallHelpOpen(true);
                    }
                  }}
                >
                  <Download className="h-4 w-4" />
                  <span className="hidden sm:inline">Instalar app</span>
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => logoutMutation.mutate()}
                disabled={logoutMutation.isPending}
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Salir</span>
              </Button>
            </div>
          </div>
        </header>
        <PwaInstallBanner />
        <Modal
          open={installHelpOpen}
          onClose={() => setInstallHelpOpen(false)}
          title="Instalar Símbol & Vito"
          description="Así la usás como app en esta PC."
          size="md"
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setInstallHelpOpen(false)}>
                Cerrar
              </Button>
              {canPrompt && (
                <Button
                  onClick={() => {
                    void promptInstall().then(() => setInstallHelpOpen(false));
                  }}
                >
                  Instalar ahora
                </Button>
              )}
            </div>
          }
        >
          <ol className="list-decimal space-y-2 pl-4 text-sm text-muted-foreground">
            <li>
              En Chrome o Edge, mirá la barra de dirección: si aparece{" "}
              <strong>⊕ Instalar</strong>, usalo.
            </li>
            <li>
              Si no: menú <strong>⋮</strong> → <strong>Instalar Símbol & Vito</strong> /{" "}
              <strong>Instalar aplicación</strong>.
            </li>
            <li>
              Si no aparece la opción, recargá la página una vez y volvé a intentar (el Service
              Worker tiene que estar activo).
            </li>
          </ol>
        </Modal>
        <main
          className={cn(
            "min-w-0 flex-1",
            isWorkspacePage
              ? "flex flex-col overflow-hidden p-3 sm:p-4"
              : "overflow-x-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]",
          )}
        >
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense
              fallback={
                <div
                  role="status"
                  className="flex h-full min-h-[40vh] items-center justify-center text-sm text-muted-foreground"
                >
                  Cargando…
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
