import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Download, Filter, Search } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CASH_MOVEMENT_LABELS, type CashMovementType } from "@cabana/shared";
import { Button } from "@/components/ui/button";
import { ListPagination } from "@/components/ui/list-pagination";
import { Skeleton, SkeletonLines, SkeletonTableRows } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ApiClientError } from "@/services/api";
import { getBrands } from "@/services/catalog";
import {
  downloadReportCsv,
  getReportsDashboard,
  getReportsLedger,
  type ReportLedgerCategory,
  type ReportsDashboardDto,
} from "@/services/reports";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

const LEDGER_PAGE_SIZE = 25;

type Tab = "resumen" | "ventas" | "inventario" | "caja" | "movimientos";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "resumen", label: "Resumen" },
  { id: "ventas", label: "Ventas" },
  { id: "inventario", label: "Inventario" },
  { id: "caja", label: "Caja / CC" },
  { id: "movimientos", label: "Movimientos" },
];

const RANGE_PRESETS = [
  { id: "7", label: "7 días", days: 7 },
  { id: "30", label: "30 días", days: 30 },
  { id: "90", label: "90 días", days: 90 },
] as const;

const LEDGER_FILTERS: Array<{ id: ReportLedgerCategory; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "sales", label: "Ventas" },
  { id: "movements", label: "Mov. manuales" },
  { id: "income", label: "Ingresos" },
  { id: "outflow", label: "Egresos" },
  { id: "voids", label: "Anulaciones" },
];

const MOVEMENT_TYPE_OPTIONS = (
  Object.entries(CASH_MOVEMENT_LABELS) as Array<[CashMovementType, string]>
).map(([value, label]) => ({ value, label }));

function money(n: number) {
  return n.toLocaleString("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function qty(n: number) {
  return n.toLocaleString("es-AR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

function todayLocal() {
  const d = new Date();
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 10);
}

function daysAgoLocal(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - Math.max(0, days - 1));
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 10);
}

function formatShortDate(value: string) {
  const parts = value.split("-");
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}`;
}

function formatDt(value: string) {
  return new Date(value).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function mutationMessage(error: unknown, fallback: string) {
  return error instanceof ApiClientError || error instanceof Error
    ? error.message
    : fallback;
}

function Panel({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card",
        className,
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-4">{children}</div>
    </section>
  );
}

function EmptyBlock({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 px-3 py-10 text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

function RankList({
  items,
  emptyTitle = "Sin datos",
  emptyDescription = "No hay movimientos en el período seleccionado.",
}: {
  items: Array<{ key: string; title: string; meta: string; value: string }>;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (items.length === 0) {
    return <EmptyBlock title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <ul className="divide-y divide-border">
      {items.map((item, index) => (
        <li
          key={item.key}
          className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">
              <span className="mr-2 text-xs text-muted-foreground">{index + 1}.</span>
              {item.title}
            </p>
            <p className="text-xs text-muted-foreground">{item.meta}</p>
          </div>
          <span className="shrink-0 text-sm font-semibold tabular-nums">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}

export function ReportsPage() {
  const canExport = useAuthStore((s) => s.hasPermission("reports:export"));
  const canSensitive = useAuthStore((s) => s.hasPermission("reports:sensitive"));

  const [from, setFrom] = useState(daysAgoLocal(30));
  const [to, setTo] = useState(todayLocal());
  const [brandId, setBrandId] = useState("");
  const [tab, setTab] = useState<Tab>("resumen");
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [rangeInitialized, setRangeInitialized] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);

  const [ledgerCategory, setLedgerCategory] = useState<ReportLedgerCategory>("all");
  const [ledgerQ, setLedgerQ] = useState("");
  const [debouncedLedgerQ, setDebouncedLedgerQ] = useState("");
  const [ledgerMovementType, setLedgerMovementType] = useState("");
  const [ledgerPage, setLedgerPage] = useState(1);

  const brandsQuery = useQuery({ queryKey: ["brands"], queryFn: getBrands });
  const reportQuery = useQuery({
    queryKey: ["reports-dashboard", from, to, brandId],
    queryFn: () =>
      getReportsDashboard({
        from,
        to,
        brandId: brandId || undefined,
      }),
  });

  const ledgerQuery = useQuery({
    queryKey: [
      "reports-ledger",
      from,
      to,
      brandId,
      ledgerCategory,
      debouncedLedgerQ,
      ledgerMovementType,
      ledgerPage,
    ],
    queryFn: () =>
      getReportsLedger({
        from,
        to,
        brandId: brandId || undefined,
        category: ledgerCategory,
        q: debouncedLedgerQ || undefined,
        movementType: ledgerMovementType || undefined,
        page: ledgerPage,
        limit: LEDGER_PAGE_SIZE,
      }),
    enabled: tab === "movimientos",
  });

  useEffect(() => {
    const days = reportQuery.data?.data.settings?.reportDefaultDays;
    if (!rangeInitialized && typeof days === "number" && days > 0) {
      setFrom(daysAgoLocal(days));
      setRangeInitialized(true);
    }
  }, [reportQuery.data, rangeInitialized]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedLedgerQ(ledgerQ.trim()), 250);
    return () => window.clearTimeout(t);
  }, [ledgerQ]);

  useEffect(() => {
    setLedgerPage(1);
  }, [from, to, brandId, ledgerCategory, debouncedLedgerQ, ledgerMovementType]);

  const data = reportQuery.data?.data;
  const brands = brandsQuery.data?.data ?? [];
  const booting =
    tab === "movimientos"
      ? ledgerQuery.isPending && !ledgerQuery.data
      : reportQuery.isPending && !reportQuery.data;
  const expiryDays =
    data?.inventory.expiryWarningDays ?? data?.settings?.expiryWarningDays ?? 14;

  const activePreset = useMemo(() => {
    const match = RANGE_PRESETS.find(
      (preset) => from === daysAgoLocal(preset.days) && to === todayLocal(),
    );
    return match?.id ?? null;
  }, [from, to]);

  const activeFilterCount =
    (brandId ? 1 : 0) +
    (tab === "movimientos" && ledgerCategory !== "all" ? 1 : 0) +
    (tab === "movimientos" && ledgerMovementType ? 1 : 0) +
    (tab === "movimientos" && debouncedLedgerQ ? 1 : 0);

  const kpis = useMemo(() => {
    if (!data) return [];
    const items = [
      { label: "Facturación", value: money(data.sales.total) },
      { label: "Ventas", value: String(data.sales.count) },
      { label: "Por cobrar", value: money(data.receivables.total) },
      { label: "Por pagar", value: money(data.payables.total) },
      { label: "Stock bajo", value: String(data.inventory.lowStock.length) },
      {
        label: "Por vencer",
        value: String(data.inventory.expiringSoon.length),
      },
    ];
    if (data.profit) {
      items.push(
        { label: "Ganancia bruta", value: money(data.profit.grossProfit) },
        { label: "Resultado neto est.", value: money(data.profit.estimatedNet) },
      );
    }
    return items;
  }, [data]);

  const chartDaily = useMemo(
    () =>
      (data?.sales.daily ?? []).map((row) => ({
        ...row,
        label: formatShortDate(row.date),
      })),
    [data],
  );

  function applyPreset(days: number) {
    setFrom(daysAgoLocal(days));
    setTo(todayLocal());
  }

  async function onExport(kind: string, label: string) {
    setExporting(kind);
    try {
      await downloadReportCsv({
        kind,
        from,
        to,
        brandId: brandId || undefined,
      });
      toast.success(`CSV de ${label} descargado`);
    } catch (error) {
      toast.error(mutationMessage(error, `No se pudo descargar ${label}`));
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col gap-3 overflow-hidden">
      <header className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
            Reportes
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Ventas, stock, caja y cuentas. Zona {data?.timezone ?? "America/Argentina/Tucuman"}.
          </p>
        </div>
        <div className="inline-flex w-full flex-wrap rounded-xl border border-border bg-muted/30 p-1 sm:w-auto">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn(
                "flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors sm:flex-none",
                tab === item.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <div className="shrink-0 space-y-2">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-end">
          <div className="inline-flex flex-wrap rounded-xl border border-border bg-muted/20 p-1">
            {RANGE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={cn(
                  "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  activePreset === preset.id
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => applyPreset(preset.days)}
              >
                {preset.label}
              </button>
            ))}
            <span
              className={cn(
                "rounded-lg px-3 py-2 text-sm font-medium",
                activePreset
                  ? "text-muted-foreground"
                  : "bg-card text-foreground shadow-sm",
              )}
            >
              Manual
            </span>
          </div>

          <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Desde</span>
              <input
                type="date"
                className={fieldClass}
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Hasta</span>
              <input
                type="date"
                className={fieldClass}
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={filtersOpen || activeFilterCount > 0 ? "default" : "outline"}
              className="px-3 sm:px-4"
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
            >
              <Filter className="h-4 w-4" />
              <span className="hidden sm:inline">Filtros</span>
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-background/20 px-1.5 text-xs">
                  {activeFilterCount}
                </span>
              )}
            </Button>
            {canExport && (
              <Button
                type="button"
                variant="outline"
                disabled={Boolean(exporting) || booting}
                onClick={() => {
                  if (tab === "inventario") onExport("inventory-low", "stock bajo");
                  else if (tab === "caja") onExport("receivables", "cuentas por cobrar");
                  else if (tab === "movimientos") onExport("ledger", "movimientos");
                  else onExport("sales", "ventas");
                }}
              >
                <Download className="h-4 w-4" />
                {exporting ? "Exportando…" : "Exportar CSV"}
              </Button>
            )}
          </div>
        </div>

        {filtersOpen && (
          <div className="grid gap-3 rounded-xl border border-border bg-card/70 p-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block space-y-1.5 text-sm">
              <span className="text-muted-foreground">Marca</span>
              <select
                className={fieldClass}
                value={brandId}
                onChange={(e) => setBrandId(e.target.value)}
              >
                <option value="">Todas</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>

            {tab === "movimientos" && (
              <>
                <label className="block space-y-1.5 text-sm sm:col-span-2 lg:col-span-1">
                  <span className="text-muted-foreground">Buscar</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                      className={cn(fieldClass, "pl-9")}
                      placeholder="Venta, motivo, caja…"
                      value={ledgerQ}
                      onChange={(e) => setLedgerQ(e.target.value)}
                    />
                  </div>
                </label>
                <label className="block space-y-1.5 text-sm">
                  <span className="text-muted-foreground">Tipo de movimiento</span>
                  <select
                    className={fieldClass}
                    value={ledgerMovementType}
                    onChange={(e) => setLedgerMovementType(e.target.value)}
                  >
                    <option value="">Todos los tipos</option>
                    {MOVEMENT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                  <p className="text-sm text-muted-foreground">Categoría</p>
                  <div className="inline-flex flex-wrap rounded-xl border border-border bg-muted/30 p-1">
                    {LEDGER_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={cn(
                          "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                          ledgerCategory === f.id
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                        onClick={() => setLedgerCategory(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {canExport && (
              <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(exporting)}
                  onClick={() => onExport("sales", "ventas")}
                >
                  CSV ventas
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(exporting)}
                  onClick={() => onExport("inventory-low", "stock bajo")}
                >
                  CSV stock bajo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(exporting)}
                  onClick={() => onExport("receivables", "cuentas por cobrar")}
                >
                  CSV cobrar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(exporting)}
                  onClick={() => onExport("payables", "cuentas por pagar")}
                >
                  CSV pagar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(exporting)}
                  onClick={() => onExport("ledger", "movimientos")}
                >
                  CSV movimientos
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {tab !== "movimientos" && reportQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {mutationMessage(reportQuery.error, "No se pudieron cargar los reportes.")}
        </div>
      )}
      {tab === "movimientos" && ledgerQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {mutationMessage(ledgerQuery.error, "No se pudieron cargar los movimientos.")}
        </div>
      )}

      <div
        className={cn(
          "min-h-0 flex-1",
          tab === "movimientos" ? "flex flex-col overflow-hidden" : "overflow-y-auto",
          ((tab === "movimientos" && ledgerQuery.isFetching && ledgerQuery.data) ||
            (tab !== "movimientos" && reportQuery.isFetching && reportQuery.data)) &&
            "opacity-70 transition-opacity",
        )}
      >
        {booting && tab !== "movimientos" && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-20 rounded-2xl" />
              ))}
            </div>
            <SkeletonLines rows={6} />
          </div>
        )}

        {!booting && data && tab === "resumen" && (
          <ResumenTab
            data={data}
            kpis={kpis}
            chartDaily={chartDaily}
            canSensitive={canSensitive}
          />
        )}

        {!booting && data && tab === "ventas" && <VentasTab data={data} />}

        {!booting && data && tab === "inventario" && (
          <InventarioTab
            data={data}
            expiryDays={expiryDays}
            canExport={canExport}
            exporting={exporting}
            onExport={onExport}
          />
        )}

        {!booting && data && tab === "caja" && (
          <CajaTab
            data={data}
            canExport={canExport}
            exporting={exporting}
            onExport={onExport}
          />
        )}

        {tab === "movimientos" && (
          <MovimientosTab
            booting={booting}
            rows={ledgerQuery.data?.data ?? []}
            meta={ledgerQuery.data?.meta}
            page={ledgerPage}
            onPageChange={setLedgerPage}
            isFetching={ledgerQuery.isFetching}
          />
        )}
      </div>
    </div>
  );
}

function ResumenTab({
  data,
  kpis,
  chartDaily,
  canSensitive,
}: {
  data: ReportsDashboardDto;
  kpis: Array<{ label: string; value: string }>;
  chartDaily: Array<{ date: string; label: string; total: number; count: number }>;
  canSensitive: boolean;
}) {
  return (
    <div className="space-y-3 pb-1">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-border bg-card px-4 py-3 shadow-sm"
          >
            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {kpi.label}
            </p>
            <p className="mt-1 font-display text-xl font-semibold tabular-nums tracking-tight">
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {data.profit?.note && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-950">
          {data.profit.note}
        </div>
      )}
      {!canSensitive && (
        <p className="text-sm text-muted-foreground">
          Las ganancias y costos requieren permiso sensible.
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Ventas por día">
          {chartDaily.length === 0 ? (
            <EmptyBlock
              title="Sin ventas"
              description="No hay facturación en el rango elegido."
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartDaily}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={56} />
                  <Tooltip
                    formatter={(v) => money(Number(v))}
                    labelFormatter={(_, payload) =>
                      payload?.[0]?.payload?.date
                        ? new Date(`${payload[0].payload.date}T12:00:00`).toLocaleDateString(
                            "es-AR",
                          )
                        : ""
                    }
                  />
                  <Bar dataKey="total" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Por marca">
          {data.sales.byBrand.length === 0 ? (
            <EmptyBlock
              title="Sin desglose"
              description="No hay ventas por marca en el período."
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.sales.byBrand}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="brandName" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={56} />
                  <Tooltip formatter={(v) => money(Number(v))} />
                  <Bar dataKey="total" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function VentasTab({ data }: { data: ReportsDashboardDto }) {
  return (
    <div className="grid gap-3 pb-1 lg:grid-cols-2">
      <Panel title="Productos más vendidos">
        <RankList
          emptyTitle="Sin productos"
          emptyDescription="No hubo ventas de productos en el período."
          items={data.sales.topProducts.map((p) => ({
            key: p.productId,
            title: p.name,
            meta: `${qty(p.qty)} uds`,
            value: money(p.total),
          }))}
        />
      </Panel>
      <Panel title="Sándwiches más vendidos">
        <RankList
          emptyTitle="Sin sándwiches"
          emptyDescription="No hubo ventas de sándwiches en el período."
          items={data.sales.topSandwiches.map((p) => ({
            key: p.productId,
            title: p.name,
            meta: `${qty(p.qty)} uds`,
            value: money(p.total),
          }))}
        />
      </Panel>
      <Panel
        title="Medios de cobro"
        className="lg:col-span-2"
        action={
          <span className="text-xs text-muted-foreground">
            Anuladas: {data.sales.voidedCount}
          </span>
        }
      >
        {data.sales.byPaymentMethod.length === 0 ? (
          <EmptyBlock
            title="Sin cobros"
            description="No hay medios de pago registrados en el período."
          />
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.sales.byPaymentMethod.map((p) => (
              <li
                key={p.code}
                className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2.5 text-sm"
              >
                <span className="truncate">{p.name}</span>
                <span className="shrink-0 font-semibold tabular-nums">{money(p.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function InventarioTab({
  data,
  expiryDays,
  canExport,
  exporting,
  onExport,
}: {
  data: ReportsDashboardDto;
  expiryDays: number;
  canExport: boolean;
  exporting: string | null;
  onExport: (kind: string, label: string) => void;
}) {
  return (
    <div className="grid gap-3 pb-1 lg:grid-cols-2">
      <Panel
        title="Stock bajo"
        action={
          canExport ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={Boolean(exporting)}
              onClick={() => onExport("inventory-low", "stock bajo")}
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
          ) : undefined
        }
      >
        <div className="-mx-4 -mb-4 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead className="sticky top-0 bg-card text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Producto</th>
                <th className="px-4 py-2 font-medium">Stock</th>
                <th className="px-4 py-2 font-medium">Mínimo</th>
              </tr>
            </thead>
            <tbody>
              {data.inventory.lowStock.map((p) => (
                <tr key={p.productId} className="border-t border-border">
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">{p.brandName}</div>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{qty(p.quantity)}</td>
                  <td className="px-4 py-2.5 tabular-nums">{qty(p.minStock)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.inventory.lowStock.length === 0 && (
            <EmptyBlock
              title="Sin stock bajo"
              description="Ningún producto está por debajo del mínimo."
            />
          )}
        </div>
      </Panel>

      <Panel title={`Vence en ${expiryDays} días`}>
        <div className="-mx-4 -mb-4 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead className="sticky top-0 bg-card text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Vence</th>
                <th className="px-4 py-2 font-medium">Producto</th>
                <th className="px-4 py-2 font-medium">Restante</th>
              </tr>
            </thead>
            <tbody>
              {data.inventory.expiringSoon.map((p, idx) => (
                <tr key={`${p.productId}-${idx}`} className="border-t border-border">
                  <td className="px-4 py-2.5 tabular-nums">
                    {p.expiresAt
                      ? new Date(p.expiresAt).toLocaleDateString("es-AR")
                      : "—"}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">{p.brandName}</div>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{qty(p.remaining)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.inventory.expiringSoon.length === 0 && (
            <EmptyBlock
              title="Sin vencimientos próximos"
              description={`No hay lotes por vencer en los próximos ${expiryDays} días.`}
            />
          )}
        </div>
      </Panel>
    </div>
  );
}

function MovimientosTab({
  booting,
  rows,
  meta,
  page,
  onPageChange,
  isFetching,
}: {
  booting: boolean;
  rows: Array<{
    id: string;
    at: string;
    kind: "movement" | "sale";
    badge: string;
    detail: string;
    meta: string;
    amount: number;
    amountTone: "in" | "out" | "neutral";
    shift: { registerName: string; status: string } | null;
  }>;
  meta?: {
    page: number;
    total: number;
    totalPages: number;
    inflow: number;
    outflow: number;
    net: number;
  };
  page: number;
  onPageChange: (page: number) => void;
  isFetching: boolean;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <div className="grid shrink-0 gap-2 sm:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card px-4 py-3">
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            Ingresos
          </p>
          <p className="mt-1 font-display text-lg font-semibold tabular-nums text-emerald-700">
            {money(meta?.inflow ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card px-4 py-3">
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            Egresos
          </p>
          <p className="mt-1 font-display text-lg font-semibold tabular-nums text-destructive">
            {money(meta?.outflow ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card px-4 py-3">
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            Neto
          </p>
          <p className="mt-1 font-display text-lg font-semibold tabular-nums">
            {money(meta?.net ?? 0)}
          </p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card">
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-muted/95 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
              <tr>
                <th className="px-3 py-2.5 font-medium">Fecha</th>
                <th className="px-3 py-2.5 font-medium">Tipo</th>
                <th className="px-3 py-2.5 font-medium">Detalle</th>
                <th className="px-3 py-2.5 font-medium">Info / Caja</th>
                <th className="px-3 py-2.5 text-right font-medium">Monto</th>
              </tr>
            </thead>
            <tbody
              className={isFetching && !booting ? "opacity-70 transition-opacity" : undefined}
            >
              {booting && <SkeletonTableRows rows={8} cols={5} />}
              {!booting &&
                rows.map((row) => (
                  <tr
                    key={row.id}
                    className="border-t border-border transition-colors hover:bg-muted/20"
                  >
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-muted-foreground">
                      {formatDt(row.at)}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                          row.kind === "sale"
                            ? "bg-accent/15 text-primary"
                            : row.amountTone === "out"
                              ? "bg-destructive/10 text-destructive"
                              : "bg-emerald-500/10 text-emerald-800",
                        )}
                      >
                        {row.amountTone === "out" ? (
                          <ArrowDownLeft className="h-3 w-3" />
                        ) : row.kind === "movement" ? (
                          <ArrowUpRight className="h-3 w-3" />
                        ) : null}
                        {row.badge}
                      </span>
                    </td>
                    <td className="max-w-[18rem] truncate px-3 py-2.5 font-medium">
                      {row.detail}
                    </td>
                    <td className="max-w-[14rem] truncate px-3 py-2.5 text-xs text-muted-foreground">
                      {row.meta}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2.5 text-right font-display font-semibold tabular-nums",
                        row.amountTone === "out"
                          ? "text-destructive"
                          : row.amountTone === "in"
                            ? "text-emerald-700"
                            : "text-foreground",
                      )}
                    >
                      {money(row.amount)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!booting && rows.length === 0 && (
            <EmptyBlock
              title="Sin movimientos"
              description="No hay ventas ni movimientos de caja en ese rango y filtros."
            />
          )}
        </div>
        {meta && meta.total > 0 && (
          <ListPagination
            page={page}
            totalPages={meta.totalPages}
            total={meta.total}
            label={meta.total === 1 ? "registro" : "registros"}
            onPageChange={onPageChange}
            compact
          />
        )}
      </div>
    </div>
  );
}

function CajaTab({
  data,
  canExport,
  exporting,
  onExport,
}: {
  data: ReportsDashboardDto;
  canExport: boolean;
  exporting: string | null;
  onExport: (kind: string, label: string) => void;
}) {
  return (
    <div className="grid gap-3 pb-1 lg:grid-cols-2">
      <Panel title="Estado de caja">
        {data.cash.open ? (
          <div className="space-y-3 text-sm">
            <div className="rounded-xl bg-emerald-500/10 px-3 py-2.5">
              <p className="text-xs font-medium tracking-wide text-emerald-800 uppercase">
                Turno abierto
              </p>
              <p className="mt-0.5 font-medium text-foreground">
                {data.cash.open.register.name}
              </p>
              <p className="text-xs text-muted-foreground">
                Desde {new Date(data.cash.open.openedAt).toLocaleString("es-AR")}
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                <p className="text-xs text-muted-foreground">Efectivo teórico</p>
                <p className="font-semibold tabular-nums">
                  {money(data.cash.open.expectedCash)}
                </p>
              </div>
              <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                <p className="text-xs text-muted-foreground">Ventas del turno</p>
                <p className="font-semibold tabular-nums">
                  {data.cash.open.summary.salesCount}
                </p>
              </div>
              <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                <p className="text-xs text-muted-foreground">Efectivo</p>
                <p className="font-semibold tabular-nums">
                  {money(data.cash.open.summary.cashSales)}
                </p>
              </div>
              <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                <p className="text-xs text-muted-foreground">Digital</p>
                <p className="font-semibold tabular-nums">
                  {money(data.cash.open.summary.digitalSales)}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <EmptyBlock
            title="Sin turno abierto"
            description="No hay una caja abierta en este momento."
          />
        )}

        {data.cash.recentClosed.length > 0 && (
          <div className="mt-4 space-y-2 border-t border-border pt-3">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Últimos cierres
            </p>
            <ul className="divide-y divide-border">
              {data.cash.recentClosed.map((c) => (
                <li
                  key={c.id}
                  className="flex items-start justify-between gap-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{c.register.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.closedAt
                        ? new Date(c.closedAt).toLocaleString("es-AR")
                        : "—"}
                    </p>
                  </div>
                  <span className="shrink-0 tabular-nums">
                    Dif. {c.difference != null ? money(c.difference) : "—"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      <div className="space-y-3">
        <Panel
          title="Cuentas por cobrar"
          action={
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tabular-nums">
                {money(data.receivables.total)}
              </span>
              {canExport && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(exporting)}
                  onClick={() => onExport("receivables", "cuentas por cobrar")}
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </Button>
              )}
            </div>
          }
        >
          <RankList
            emptyTitle="Sin saldos deudores"
            emptyDescription="Ningún cliente tiene saldo pendiente."
            items={data.receivables.customers.slice(0, 12).map((c) => ({
              key: c.id,
              title: c.name,
              meta: c.code,
              value: money(c.balance),
            }))}
          />
        </Panel>

        <Panel
          title="Cuentas por pagar"
          action={
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tabular-nums">
                {money(data.payables.total)}
              </span>
              {canExport && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(exporting)}
                  onClick={() => onExport("payables", "cuentas por pagar")}
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </Button>
              )}
            </div>
          }
        >
          <RankList
            emptyTitle="Sin saldos a proveedores"
            emptyDescription="No hay cuentas por pagar pendientes."
            items={data.payables.suppliers.slice(0, 12).map((s) => ({
              key: s.id,
              title: s.name,
              meta: s.code,
              value: money(s.balance),
            }))}
          />
        </Panel>
      </div>
    </div>
  );
}
