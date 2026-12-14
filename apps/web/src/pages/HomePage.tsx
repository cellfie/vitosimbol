import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ClipboardList,
  Database,
  Download,
  Package,
  Search,
  Store,
  Wallet,
  Wifi,
  ShoppingCart,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { cn } from "@/lib/utils";
import { getHealth, getReady } from "@/services/health";
import {
  getOpenShift,
  getPosCatalog,
  getPosSales,
  type PosCatalogItem,
} from "@/services/pos";
import { useAuthStore } from "@/stores/auth-store";

const SEARCH_LIMIT = 12;

function money(n: number) {
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS" });
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function productPrice(product: PosCatalogItem) {
  return product.sandwichRecipe?.finalPrice ?? product.salePrice;
}

function stockLabel(product: PosCatalogItem) {
  if (product.isSandwich) return `${product.availablePortions ?? product.stock} disp.`;
  if (product.dualMode) {
    return `${product.intactUnits} u · ${product.openedStock} ${product.baseUnit.symbol}`;
  }
  return `${product.stock} ${product.baseUnit.symbol}`;
}

function posAddPath(product: PosCatalogItem) {
  const params = new URLSearchParams({
    add: product.id,
    q: product.name,
  });
  return `/pos?${params.toString()}`;
}

function posSearchPath(term: string) {
  const params = new URLSearchParams({ q: term });
  return `/pos?${params.toString()}`;
}

export function HomePage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const canPos = useAuthStore((s) => s.hasPermission("pos:view"));
  const canSell = useAuthStore((s) => s.hasPermission("pos:create"));
  const canCash = useAuthStore((s) => s.hasPermission("cash:view"));
  const canStock = useAuthStore((s) => s.hasPermission("products:view"));
  const canReports = useAuthStore((s) => s.hasPermission("reports:view"));
  const firstName = user?.fullName.split(" ")[0] ?? "equipo";

  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [systemOpen, setSystemOpen] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(query.trim()), 220);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (canPos) searchRef.current?.focus();
  }, [canPos]);

  const shiftQuery = useQuery({
    queryKey: ["pos-shift"],
    queryFn: getOpenShift,
    enabled: canPos,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  const shift = shiftQuery.data?.data ?? null;
  const shiftId = shift?.id ?? null;

  const catalogQuery = useQuery({
    queryKey: ["pos-catalog", "home-search", debouncedQ],
    queryFn: () => getPosCatalog({ q: debouncedQ }),
    enabled: canPos && debouncedQ.length >= 1,
    placeholderData: (prev) => prev,
  });

  const ordersQuery = useQuery({
    queryKey: ["pos-sales", "orders", shiftId, 1],
    queryFn: () =>
      getPosSales({
        saleKind: "ORDER",
        status: "OPEN",
        cashShiftId: shiftId!,
        page: 1,
        limit: 5,
      }),
    enabled: canPos && Boolean(shiftId),
    staleTime: 15_000,
  });

  const recentSalesQuery = useQuery({
    queryKey: ["pos-sales", "home-recent", shiftId],
    queryFn: () =>
      getPosSales({
        status: "COMPLETED",
        cashShiftId: shiftId!,
        page: 1,
        limit: 5,
      }),
    enabled: canPos && Boolean(shiftId),
    staleTime: 15_000,
  });

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: getHealth,
    enabled: systemOpen,
  });
  const readyQuery = useQuery({
    queryKey: ["ready"],
    queryFn: getReady,
    retry: 1,
    enabled: systemOpen,
  });
  const {
    installed,
    offline,
    swReady,
    canPrompt,
    showIosInstallHint,
    promptInstall,
    resetDismiss,
  } = usePwaInstall();

  const results = useMemo(
    () => (catalogQuery.data?.data ?? []).slice(0, SEARCH_LIMIT),
    [catalogQuery.data?.data],
  );
  const openOrders = ordersQuery.data?.data ?? [];
  const recentSales = recentSalesQuery.data?.data ?? [];
  const openOrdersTotal = ordersQuery.data?.meta?.total ?? openOrders.length;
  const searching = debouncedQ.length >= 1;
  const catalogBusy =
    searching && (catalogQuery.isPending || catalogQuery.isFetching || catalogQuery.isPlaceholderData);

  function goToSale(product: PosCatalogItem) {
    navigate(posAddPath(product));
  }

  function onSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || !results[0]) return;
    e.preventDefault();
    if (canSell) goToSale(results[0]);
    else navigate(posSearchPath(results[0].name));
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-primary sm:text-4xl">
              Hola, {firstName}
            </h1>
            <p className="max-w-xl text-sm text-muted-foreground sm:text-base">
              Sesión como <strong className="text-foreground">{user?.roleName}</strong>.
              {canPos
                ? " Consultá precios al toque o empezá una venta desde acá."
                : " Usá el menú para abrir los módulos que tenés habilitados."}
            </p>
          </div>
          {canPos && (
            <div
              className={cn(
                "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold",
                shift
                  ? "bg-accent/15 text-accent"
                  : "bg-destructive/10 text-destructive",
              )}
              role="status"
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  shift ? "bg-accent" : "bg-destructive",
                )}
                aria-hidden
              />
              {shiftQuery.isPending && !shiftQuery.data
                ? "Caja…"
                : shift
                  ? `Caja abierta · ${shift.register.name}`
                  : "Sin turno de caja"}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {canPos && (
            <Button asChild>
              <Link to="/pos">{shift ? "Ir a ventas" : "Abrir turno y vender"}</Link>
            </Button>
          )}
          {canCash && (
            <Button asChild variant="outline">
              <Link to="/cash">Caja</Link>
            </Button>
          )}
          {canPos && openOrdersTotal > 0 && (
            <Button asChild variant="outline">
              <Link to="/pos?tab=orders">
                Pedidos abiertos ({openOrdersTotal})
              </Link>
            </Button>
          )}
          {!installed && (
            <Button
              variant="outline"
              onClick={() => {
                resetDismiss?.();
                if (canPrompt) void promptInstall();
                else
                  window.alert(
                    "En Chrome/Edge: menú ⋮ → Instalar aplicación (o el ícono ⊕ en la barra de dirección). Si no aparece, recargá la página una vez.",
                  );
              }}
            >
              Instalar app
            </Button>
          )}
        </div>
        {showIosInstallHint && (
          <p className="text-sm text-muted-foreground">
            En iPhone/iPad: <strong>Compartir</strong> → <strong>Agregar a pantalla de inicio</strong>.
          </p>
        )}
      </section>

      {canPos && (
        <section className="space-y-3" aria-labelledby="home-price-search-title">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2
                id="home-price-search-title"
                className="font-display text-xl text-primary sm:text-2xl"
              >
                Consulta rápida de precios
              </h2>
              <p className="text-sm text-muted-foreground">
                Buscá por nombre, SKU o código. Enter agrega el primero a la venta.
              </p>
            </div>
            {searching && (
              <button
                type="button"
                className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                Limpiar
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKeyDown}
              placeholder="Buscar producto o sándwich…"
              className="h-12 w-full rounded-2xl border border-input bg-card pl-11 pr-4 text-base outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30"
              aria-label="Buscar precios"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {!searching ? (
            <p className="text-sm text-muted-foreground">
              Escribí al menos un carácter para ver precios y stock.
              {!shift && canSell ? (
                <>
                  {" "}
                  Si no hay turno, al agregar se te pedirá abrirlo en Ventas.
                </>
              ) : null}
            </p>
          ) : catalogQuery.isPending && !catalogQuery.data ? (
            <div className="space-y-2" role="status" aria-label="Buscando">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16 rounded-xl" />
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border px-4 py-8 text-center">
              {catalogBusy ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Buscando…
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Sin resultados para “{debouncedQ}”.
                </p>
              )}
            </div>
          ) : (
            <ul
              className={cn(
                "divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-sm",
                catalogQuery.isFetching && "opacity-80 transition-opacity",
              )}
            >
              {results.map((product) => {
                const price = productPrice(product);
                return (
                  <li key={product.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-foreground">{product.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {product.brand.name}
                        {product.category ? ` · ${product.category.name}` : ""}
                        {product.isSandwich ? " · Sándwich" : ""}
                        {product.sku ? ` · ${product.sku}` : ""}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Stock: {stockLabel(product)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                      <div className="text-right">
                        <p className="font-display text-lg text-primary tabular-nums">
                          {money(price)}
                        </p>
                        {product.dualMode && (
                          <p className="text-[11px] text-muted-foreground">
                            /kg
                            {product.unitSalePrice != null
                              ? ` · ${money(product.unitSalePrice)}/u`
                              : ""}
                          </p>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => navigate(posSearchPath(product.name))}
                        >
                          Ver
                        </Button>
                        {canSell && (
                          <Button size="sm" onClick={() => goToSale(product)}>
                            <ShoppingCart className="mr-1.5 h-3.5 w-3.5" />
                            Vender
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {canPos && shiftId && (openOrders.length > 0 || recentSales.length > 0) && (
        <section className="grid gap-4 md:grid-cols-2">
          {openOrders.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-lg text-primary">
                  <ClipboardList className="h-4 w-4 text-accent" />
                  Pedidos abiertos
                </h2>
                <Link
                  to="/pos?tab=orders"
                  className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                >
                  Ver todos
                </Link>
              </div>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                {openOrders.map((sale) => (
                  <li key={sale.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {sale.customerName || sale.number}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {sale.number} · {formatTime(sale.createdAt)}
                      </p>
                    </div>
                    <p className="shrink-0 font-display text-sm text-primary tabular-nums">
                      {money(sale.total)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {recentSales.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-lg text-primary">
                  <Store className="h-4 w-4 text-accent" />
                  Últimas ventas del turno
                </h2>
                <Link
                  to="/pos"
                  className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                >
                  Ir a ventas
                </Link>
              </div>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                {recentSales.map((sale) => (
                  <li key={sale.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{sale.number}</p>
                      <p className="text-xs text-muted-foreground">
                        {sale.customerName || "Mostrador"} · {formatTime(sale.createdAt)}
                      </p>
                    </div>
                    <p className="shrink-0 font-display text-sm text-primary tabular-nums">
                      {money(sale.total)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-lg text-primary">Accesos</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {canPos && (
            <QuickLink to="/pos" icon={Store} label="Ventas" detail="Cobrar y pedidos" />
          )}
          {canCash && (
            <QuickLink to="/cash" icon={Wallet} label="Caja" detail="Turno y movimientos" />
          )}
          {canStock && (
            <QuickLink to="/stock/products" icon={Package} label="Stock" detail="Productos" />
          )}
          {canReports && (
            <QuickLink to="/reports" icon={Activity} label="Reportes" detail="Resumen del día" />
          )}
        </div>
      </section>

      <section className="space-y-3 border-t border-border pt-6">
        <button
          type="button"
          className="flex w-full items-center justify-between gap-2 text-left"
          onClick={() => setSystemOpen((v) => !v)}
          aria-expanded={systemOpen}
        >
          <span className="text-sm font-semibold text-foreground">Estado del sistema</span>
          <span className="text-xs text-muted-foreground">
            {offline ? "Sin conexión" : "En línea"}
            {installed ? " · App instalada" : swReady ? " · PWA lista" : ""}
            {" · "}
            {systemOpen ? "Ocultar" : "Ver detalle"}
          </span>
        </button>
        {systemOpen && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatusChip
              icon={Activity}
              title="API"
              loading={healthQuery.isLoading}
              ok={healthQuery.isSuccess}
              detail={healthQuery.data?.service ?? healthQuery.error?.message}
            />
            <StatusChip
              icon={Database}
              title="Base de datos"
              loading={readyQuery.isLoading}
              ok={readyQuery.data?.database === "up"}
              detail={
                readyQuery.data
                  ? `DB ${readyQuery.data.database}`
                  : readyQuery.error?.message
              }
            />
            <StatusChip
              icon={Download}
              title="PWA"
              loading={false}
              ok={installed || swReady}
              detail={
                installed
                  ? "Instalada"
                  : swReady
                    ? "Service Worker listo"
                    : "Registrando…"
              }
            />
            <StatusChip
              icon={Wifi}
              title="Conexión"
              loading={false}
              ok={!offline}
              detail={offline ? "Offline — UI cacheada" : "Online"}
            />
          </div>
        )}
      </section>
    </div>
  );
}

function QuickLink({
  to,
  icon: Icon,
  label,
  detail,
}: {
  to: string;
  icon: typeof Store;
  label: string;
  detail: string;
}) {
  return (
    <Link
      to={to}
      className="flex items-start gap-3 rounded-2xl border border-border bg-card px-4 py-3 transition hover:border-accent hover:shadow-sm"
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
    </Link>
  );
}

function StatusChip({
  icon: Icon,
  title,
  loading,
  ok,
  detail,
}: {
  icon: typeof Activity;
  title: string;
  loading: boolean;
  ok: boolean;
  detail?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card/90 px-3 py-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 text-accent" />
          <p className="text-xs font-semibold">{title}</p>
        </div>
        <span
          className={cn(
            "text-[11px] font-medium",
            loading
              ? "text-muted-foreground"
              : ok
                ? "text-accent"
                : "text-destructive",
          )}
        >
          {loading ? "…" : ok ? "OK" : "Error"}
        </span>
      </div>
      <p className="truncate text-xs text-muted-foreground">{detail ?? "—"}</p>
    </div>
  );
}
