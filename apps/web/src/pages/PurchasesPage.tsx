import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  Filter,
  Package,
  Search,
  Truck,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  PURCHASE_STATUS_LABELS,
  SUPPLIER_LEDGER_LABELS,
  type PurchaseStatus,
  type SupplierLedgerType,
} from "@cabana/shared";
import { Button } from "@/components/ui/button";
import { ListPagination } from "@/components/ui/list-pagination";
import { Modal } from "@/components/ui/modal";
import { SkeletonLines, SkeletonTableRows } from "@/components/ui/skeleton";
import { PurchaseCreateModal } from "@/components/purchases/PurchaseCreateModal";
import {
  formatMoneyTyping,
  parseMoneyInput,
} from "@/lib/input-format";
import { cn } from "@/lib/utils";
import { ApiClientError } from "@/services/api";
import {
  adjustSupplier,
  createSupplier,
  getPurchase,
  getPurchases,
  getSupplier,
  getSuppliers,
  paySupplier,
  receivePurchase,
  updateSupplier,
  voidPurchase,
  type SupplierDto,
} from "@/services/purchases";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

const PAGE_SIZE = 15;
const DETAIL_PAGE_SIZE = 8;

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

type MainTab = "compras" | "proveedores";
type StatusFilter = "active" | "inactive" | "all";
type PurchaseStatusFilter = "" | PurchaseStatus;
type SupplierDetailTab = "ledger" | "purchases";

const emptySupplierForm = {
  name: "",
  phone: "",
  email: "",
  document: "",
  notes: "",
};

function money(n: number) {
  return n.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDt(value: string) {
  return new Date(value).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function mutationMessage(error: unknown, fallback: string) {
  return error instanceof ApiClientError ? error.message : fallback;
}

function statusBadgeClass(status: string) {
  if (status === "RECEIVED") return "bg-emerald-500/15 text-emerald-800";
  if (status === "VOIDED") return "bg-destructive/10 text-destructive";
  return "bg-amber-500/15 text-amber-900";
}

function DetailSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}

function DetailField({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-1 rounded-lg bg-muted/40 px-3 py-2.5", className)}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="break-words text-sm font-medium leading-snug text-foreground">
        {children}
      </div>
    </div>
  );
}

export function PurchasesPage() {
  const [tab, setTab] = useState<MainTab>("compras");

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col gap-3 overflow-hidden">
      <header className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
            Compras
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Proveedores, recepción de mercadería y pagos.
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-border bg-card p-1 shadow-sm">
          <button
            type="button"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition",
              tab === "compras"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
            onClick={() => setTab("compras")}
          >
            <Package className="h-3.5 w-3.5" />
            Compras
          </button>
          <button
            type="button"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition",
              tab === "proveedores"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
            onClick={() => setTab("proveedores")}
          >
            <Truck className="h-3.5 w-3.5" />
            Proveedores
          </button>
        </div>
      </header>

      {tab === "compras" ? <PurchasesPanel /> : <SuppliersPanel />}
    </div>
  );
}

function PurchasesPanel() {
  const queryClient = useQueryClient();
  const canCreate = useAuthStore((s) => s.hasPermission("purchases:create"));
  const canAuthorize = useAuthStore((s) => s.hasPermission("purchases:authorize"));

  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<PurchaseStatusFilter>("");
  const [supplierFilter, setSupplierFilter] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, statusFilter, supplierFilter]);

  const purchasesQuery = useQuery({
    queryKey: ["purchases", debouncedQ, statusFilter, supplierFilter, page],
    queryFn: () =>
      getPurchases({
        q: debouncedQ || undefined,
        status: statusFilter || undefined,
        supplierId: supplierFilter || undefined,
        page,
        limit: PAGE_SIZE,
      }),
  });

  const suppliersOptionsQuery = useQuery({
    queryKey: ["suppliers-options"],
    queryFn: () => getSuppliers({ status: "active", limit: 200, page: 1 }),
  });

  const detailQuery = useQuery({
    queryKey: ["purchase", selectedId],
    queryFn: () => getPurchase(selectedId!),
    enabled: Boolean(selectedId),
  });

  const purchases = purchasesQuery.data?.data ?? [];
  const meta = purchasesQuery.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 1;
  const safePage = Math.min(Math.max(1, page), Math.max(1, totalPages));
  const suppliers = suppliersOptionsQuery.data?.data ?? [];
  const detail = detailQuery.data?.data ?? null;
  const listBooting = purchasesQuery.isLoading && !purchasesQuery.data;

  const activeFilterCount =
    (statusFilter ? 1 : 0) + (supplierFilter ? 1 : 0);

  const invalidate = async (purchaseId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["purchases"] }),
      queryClient.invalidateQueries({ queryKey: ["suppliers"] }),
      queryClient.invalidateQueries({ queryKey: ["supplier"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory-balances"] }),
      queryClient.invalidateQueries({ queryKey: ["cash-shift"] }),
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      purchaseId
        ? queryClient.invalidateQueries({ queryKey: ["purchase", purchaseId] })
        : Promise.resolve(),
    ]);
  };

  const receiveMutation = useMutation({
    mutationFn: receivePurchase,
    onSuccess: async (res) => {
      toast.success("Compra recibida e ingresada a stock");
      await invalidate(res.data.id);
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo recibir la compra")),
  });

  const voidMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      voidPurchase(id, { reason }),
    onSuccess: async (res) => {
      setVoidOpen(false);
      setVoidReason("");
      toast.success("Compra anulada");
      await invalidate(res.data.id);
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo anular la compra")),
  });

  function clearFilters() {
    setStatusFilter("");
    setSupplierFilter("");
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className={cn(fieldClass, "pl-9")}
              placeholder="Buscar nº, proveedor o notas…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <Button
            type="button"
            variant={filtersOpen || activeFilterCount > 0 ? "default" : "outline"}
            className="shrink-0 px-3 sm:px-4"
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <Filter className="h-4 w-4" />
            <span className="hidden sm:inline">Filtros</span>
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-background/20 px-1.5 text-xs">
                {activeFilterCount}
              </span>
            )}
            <ChevronDown
              className={cn(
                "hidden h-3.5 w-3.5 transition-transform sm:inline",
                filtersOpen && "rotate-180",
              )}
            />
          </Button>
        </div>
        {canCreate && (
          <Button
            type="button"
            className="w-full sm:w-auto"
            onClick={() => setCreateOpen(true)}
          >
            Nueva compra
          </Button>
        )}
      </div>

      {filtersOpen && (
        <div className="grid shrink-0 gap-3 rounded-xl border border-border bg-card/70 p-3 sm:grid-cols-3">
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">Estado</span>
            <select
              className={fieldClass}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as PurchaseStatusFilter)}
            >
              <option value="">Todos</option>
              <option value="DRAFT">Borrador / pendiente</option>
              <option value="RECEIVED">Recibida</option>
              <option value="VOIDED">Anulada</option>
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">Proveedor</span>
            <select
              className={fieldClass}
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
            >
              <option value="">Todos</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <Button type="button" variant="outline" className="w-full" onClick={clearFilters}>
              Limpiar filtros
            </Button>
          </div>
        </div>
      )}

      {purchasesQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {mutationMessage(purchasesQuery.error, "No se pudieron cargar las compras.")}
        </div>
      )}

      {/* Mobile */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:hidden">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
          {listBooting && <SkeletonLines rows={5} />}
          {!listBooting && purchases.length === 0 && (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              No hay compras con esos criterios.
            </p>
          )}
          {purchases.map((p) => (
            <button
              key={p.id}
              type="button"
              className="w-full rounded-xl border border-border bg-card p-3.5 text-left shadow-sm transition-colors active:bg-muted/50"
              onClick={() => setSelectedId(p.id)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs text-muted-foreground">{p.number}</p>
                  <p className="mt-0.5 truncate font-medium">{p.supplier.name}</p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium",
                    statusBadgeClass(p.status),
                  )}
                >
                  {PURCHASE_STATUS_LABELS[p.status as PurchaseStatus] ?? p.status}
                </span>
              </div>
              <div className="mt-3 flex items-end justify-between text-sm">
                <span className="text-xs text-muted-foreground">{formatDt(p.createdAt)}</span>
                <span className="font-semibold tabular-nums">${money(p.total)}</span>
              </div>
            </button>
          ))}
        </div>
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          total={total}
          label={total === 1 ? "compra" : "compras"}
          onPageChange={setPage}
          compact
          className="mt-2 rounded-xl border border-border"
        />
      </div>

      {/* Desktop */}
      <section className="hidden min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:flex">
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
              <tr>
                <th className="px-4 py-2.5 font-medium">Número</th>
                <th className="px-4 py-2.5 font-medium">Fecha</th>
                <th className="px-4 py-2.5 font-medium">Proveedor</th>
                <th className="px-4 py-2.5 font-medium text-right">Ítems</th>
                <th className="px-4 py-2.5 font-medium text-right">Total</th>
                <th className="px-4 py-2.5 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {listBooting && <SkeletonTableRows cols={6} rows={8} />}
              {!listBooting && purchases.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center text-sm text-muted-foreground">
                    No hay compras con esos criterios.
                  </td>
                </tr>
              )}
              {purchases.map((p) => (
                <tr
                  key={p.id}
                  className={cn(
                    "cursor-pointer border-t border-border transition-colors",
                    p.id === selectedId ? "bg-primary/8" : "hover:bg-muted/40",
                  )}
                  onClick={() => setSelectedId(p.id)}
                >
                  <td className="px-4 py-3 font-mono text-xs">{p.number}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {formatDt(p.createdAt)}
                  </td>
                  <td className="px-4 py-3 font-medium">{p.supplier.name}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{p.items.length}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    ${money(p.total)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium",
                        statusBadgeClass(p.status),
                      )}
                    >
                      {PURCHASE_STATUS_LABELS[p.status as PurchaseStatus] ?? p.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          total={total}
          label={total === 1 ? "compra" : "compras"}
          onPageChange={setPage}
        />
      </section>

      {/* Detalle compra */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => {
          setSelectedId(null);
          setVoidOpen(false);
        }}
        title={detail?.number ?? "Compra"}
        size="2xl"
        headerExtra={
          detail ? (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex rounded-md px-2 py-0.5 text-xs font-medium",
                  statusBadgeClass(detail.status),
                )}
              >
                {PURCHASE_STATUS_LABELS[detail.status as PurchaseStatus] ?? detail.status}
              </span>
              <span className="text-sm text-muted-foreground">
                {detail.supplier.code} · {detail.supplier.name}
              </span>
              <span className="text-sm font-semibold tabular-nums">
                ${money(detail.total)}
              </span>
            </div>
          ) : undefined
        }
        footer={
          detail ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                onClick={() => setSelectedId(null)}
              >
                Cerrar
              </Button>
              {canAuthorize && detail.status === "DRAFT" && (
                <Button
                  type="button"
                  className="w-full sm:w-auto"
                  disabled={receiveMutation.isPending}
                  onClick={() => receiveMutation.mutate(detail.id)}
                >
                  {receiveMutation.isPending ? "Recibiendo…" : "Recibir e ingresar stock"}
                </Button>
              )}
              {canAuthorize && detail.status !== "VOIDED" && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full border-destructive/40 text-destructive hover:bg-destructive/10 sm:w-auto"
                  onClick={() => {
                    setVoidReason("");
                    voidMutation.reset();
                    setVoidOpen(true);
                  }}
                >
                  Anular
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {detailQuery.isLoading && !detail && <SkeletonLines rows={4} />}
        {detailQuery.isError && (
          <p className="text-sm text-destructive">
            {mutationMessage(detailQuery.error, "No se pudo cargar la compra.")}
          </p>
        )}
        {detail && (
          <div className="space-y-5">
            <DetailSection title="Datos">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <DetailField label="Proveedor">
                  {detail.supplier.name} ({detail.supplier.code})
                </DetailField>
                <DetailField label="Alta">{formatDt(detail.createdAt)}</DetailField>
                <DetailField label="Recepción">
                  {detail.receivedAt ? formatDt(detail.receivedAt) : "—"}
                </DetailField>
                {detail.notes && (
                  <DetailField label="Notas" className="sm:col-span-2 lg:col-span-3">
                    {detail.notes}
                  </DetailField>
                )}
                {detail.voidReason && (
                  <DetailField label="Motivo anulación" className="sm:col-span-2 lg:col-span-3">
                    {detail.voidReason}
                  </DetailField>
                )}
              </div>
            </DetailSection>

            <DetailSection title="Ítems">
              <div className="overflow-hidden rounded-xl border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Producto</th>
                      <th className="px-3 py-2 text-right font-medium">Cant.</th>
                      <th className="px-3 py-2 text-right font-medium">Costo u.</th>
                      <th className="px-3 py-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.items.map((item) => (
                      <tr key={item.id} className="border-t border-border">
                        <td className="px-3 py-2.5 font-medium">{item.productName}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {item.quantity.toLocaleString("es-AR")}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          ${money(item.unitCost)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                          ${money(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex justify-end border-t border-border bg-muted/20 px-3 py-2.5">
                  <span className="font-display text-lg font-semibold tabular-nums">
                    ${money(detail.total)}
                  </span>
                </div>
              </div>
            </DetailSection>
          </div>
        )}
      </Modal>

      {/* Anular */}
      <Modal
        open={voidOpen}
        onClose={() => {
          setVoidOpen(false);
          voidMutation.reset();
        }}
        title="Anular compra"
        description="Si ya estaba recibida, se revierte stock y el cargo al proveedor."
        nested
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setVoidOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={voidMutation.isPending || voidReason.trim().length < 3}
              onClick={() => {
                if (!selectedId) return;
                voidMutation.mutate({ id: selectedId, reason: voidReason.trim() });
              }}
            >
              {voidMutation.isPending ? "Anulando…" : "Confirmar anulación"}
            </Button>
          </div>
        }
      >
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Motivo</span>
          <input
            className={fieldClass}
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="Mínimo 3 caracteres"
            autoFocus
          />
        </label>
      </Modal>

      <PurchaseCreateModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(purchaseId) => setSelectedId(purchaseId)}
      />
    </div>
  );
}

function SuppliersPanel() {
  const queryClient = useQueryClient();
  const canCreate = useAuthStore((s) => s.hasPermission("suppliers:create"));
  const canEdit = useAuthStore((s) => s.hasPermission("suppliers:edit"));

  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [debtOnly, setDebtOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [detailTab, setDetailTab] = useState<SupplierDetailTab>("ledger");
  const [ledgerPage, setLedgerPage] = useState(1);
  const [purchasesPage, setPurchasesPage] = useState(1);

  const [form, setForm] = useState(emptySupplierForm);
  const [payForm, setPayForm] = useState({
    amount: "",
    paymentMethodCode: "TRANSFER",
    notes: "",
    registerInCash: false,
  });
  const [adjForm, setAdjForm] = useState({ amount: "", reason: "" });

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, debtOnly, statusFilter]);

  useEffect(() => {
    setLedgerPage(1);
    setPurchasesPage(1);
    setDetailTab("ledger");
  }, [selectedId]);

  const listQuery = useQuery({
    queryKey: ["suppliers", debouncedQ, debtOnly, statusFilter, page],
    queryFn: () =>
      getSuppliers({
        q: debouncedQ || undefined,
        withBalanceOnly: debtOnly || undefined,
        status: statusFilter,
        page,
        limit: PAGE_SIZE,
      }),
  });

  const detailQuery = useQuery({
    queryKey: ["supplier", selectedId],
    queryFn: () => getSupplier(selectedId!),
    enabled: Boolean(selectedId),
  });

  const suppliers = useMemo(() => listQuery.data?.data ?? [], [listQuery.data?.data]);
  const meta = listQuery.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 1;
  const safePage = Math.min(Math.max(1, page), Math.max(1, totalPages));
  const detail = detailQuery.data?.data ?? null;
  const listBooting = listQuery.isLoading && !listQuery.data;
  const activeFilterCount =
    (statusFilter !== "active" ? 1 : 0) + (debtOnly ? 1 : 0);

  const ledgerRows = detail?.ledger ?? [];
  const ledgerTotalPages = Math.max(1, Math.ceil(ledgerRows.length / DETAIL_PAGE_SIZE));
  const safeLedgerPage = Math.min(ledgerPage, ledgerTotalPages);
  const pagedLedger = ledgerRows.slice(
    (safeLedgerPage - 1) * DETAIL_PAGE_SIZE,
    safeLedgerPage * DETAIL_PAGE_SIZE,
  );

  const purchaseRows = detail?.purchases ?? [];
  const purchasesTotalPages = Math.max(
    1,
    Math.ceil(purchaseRows.length / DETAIL_PAGE_SIZE),
  );
  const safePurchasesPage = Math.min(purchasesPage, purchasesTotalPages);
  const pagedPurchases = purchaseRows.slice(
    (safePurchasesPage - 1) * DETAIL_PAGE_SIZE,
    safePurchasesPage * DETAIL_PAGE_SIZE,
  );

  const debtListed = useMemo(
    () => suppliers.reduce((s, c) => s + Math.max(0, c.currentBalance), 0),
    [suppliers],
  );

  const invalidate = async (id?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["suppliers"] }),
      queryClient.invalidateQueries({ queryKey: ["suppliers-options"] }),
      queryClient.invalidateQueries({ queryKey: ["purchases"] }),
      queryClient.invalidateQueries({ queryKey: ["cash-shift"] }),
      id
        ? queryClient.invalidateQueries({ queryKey: ["supplier", id] })
        : Promise.resolve(),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: createSupplier,
    onSuccess: async (res) => {
      setCreateOpen(false);
      setForm(emptySupplierForm);
      setSelectedId(res.data.id);
      toast.success("Proveedor creado");
      await invalidate(res.data.id);
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo crear el proveedor")),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Parameters<typeof updateSupplier>[1] }) =>
      updateSupplier(id, input),
    onSuccess: async (_r, vars) => {
      setEditOpen(false);
      toast.success("Proveedor actualizado");
      await invalidate(vars.id);
    },
    onError: (error) =>
      toast.error(mutationMessage(error, "No se pudo actualizar el proveedor")),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateSupplier(id, { isActive }),
    onSuccess: async (_r, vars) => {
      toast.success(vars.isActive ? "Proveedor activado" : "Proveedor desactivado");
      await invalidate(vars.id);
    },
    onError: (error) =>
      toast.error(mutationMessage(error, "No se pudo cambiar el estado")),
  });

  const payMutation = useMutation({
    mutationFn: () =>
      paySupplier(selectedId!, {
        amount: parseMoneyInput(payForm.amount),
        paymentMethodCode: payForm.paymentMethodCode,
        notes: payForm.notes || null,
        registerInCash: payForm.registerInCash,
      }),
    onSuccess: async () => {
      setPayOpen(false);
      setPayForm({
        amount: "",
        paymentMethodCode: "TRANSFER",
        notes: "",
        registerInCash: false,
      });
      toast.success("Pago registrado");
      await invalidate(selectedId ?? undefined);
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo registrar el pago")),
  });

  const adjMutation = useMutation({
    mutationFn: () =>
      adjustSupplier(selectedId!, {
        amount: parseMoneyInput(adjForm.amount),
        reason: adjForm.reason,
      }),
    onSuccess: async () => {
      setAdjustOpen(false);
      setAdjForm({ amount: "", reason: "" });
      toast.success("Ajuste guardado");
      await invalidate(selectedId ?? undefined);
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo guardar el ajuste")),
  });

  function openCreate() {
    setForm(emptySupplierForm);
    createMutation.reset();
    setCreateOpen(true);
  }

  function openEdit() {
    if (!detail) return;
    setForm({
      name: detail.name,
      phone: detail.phone ?? "",
      email: detail.email ?? "",
      document: detail.document ?? "",
      notes: detail.notes ?? "",
    });
    updateMutation.reset();
    setEditOpen(true);
  }

  function openPay() {
    if (!detail) return;
    setPayForm({
      amount:
        detail.currentBalance > 0
          ? detail.currentBalance.toLocaleString("es-AR", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })
          : "",
      paymentMethodCode: "TRANSFER",
      notes: "",
      registerInCash: false,
    });
    payMutation.reset();
    setPayOpen(true);
  }

  function openAdjust() {
    setAdjForm({ amount: "", reason: "" });
    adjMutation.reset();
    setAdjustOpen(true);
  }

  function submitSupplierForm(e: FormEvent, mode: "create" | "edit") {
    e.preventDefault();
    const payload = {
      name: form.name,
      phone: form.phone || null,
      email: form.email || null,
      document: form.document || null,
      notes: form.notes || null,
    };
    if (mode === "create") createMutation.mutate(payload);
    else if (selectedId) updateMutation.mutate({ id: selectedId, input: payload });
  }

  const supplierFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block space-y-1.5 sm:col-span-2">
        <span className="text-sm font-medium">Nombre *</span>
        <input
          className={fieldClass}
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          required
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Teléfono</span>
        <input
          className={fieldClass}
          value={form.phone}
          onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Documento</span>
        <input
          className={fieldClass}
          value={form.document}
          onChange={(e) => setForm((f) => ({ ...f, document: e.target.value }))}
        />
      </label>
      <label className="block space-y-1.5 sm:col-span-2">
        <span className="text-sm font-medium">Email</span>
        <input
          className={fieldClass}
          type="email"
          value={form.email}
          onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
        />
      </label>
      <label className="block space-y-1.5 sm:col-span-2">
        <span className="text-sm font-medium">Notas</span>
        <textarea
          className="min-h-20 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30"
          value={form.notes}
          onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
        />
      </label>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className={cn(fieldClass, "pl-9")}
              placeholder="Buscar por nombre, código, teléfono…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <Button
            type="button"
            variant={filtersOpen || activeFilterCount > 0 ? "default" : "outline"}
            className="shrink-0 px-3 sm:px-4"
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <Filter className="h-4 w-4" />
            <span className="hidden sm:inline">Filtros</span>
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-background/20 px-1.5 text-xs">
                {activeFilterCount}
              </span>
            )}
            <ChevronDown
              className={cn(
                "hidden h-3.5 w-3.5 transition-transform sm:inline",
                filtersOpen && "rotate-180",
              )}
            />
          </Button>
        </div>
        {canCreate && (
          <Button type="button" className="w-full sm:w-auto" onClick={openCreate}>
            Nuevo proveedor
          </Button>
        )}
      </div>

      {filtersOpen && (
        <div className="grid shrink-0 gap-3 rounded-xl border border-border bg-card/70 p-3 sm:grid-cols-3">
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">Estado</span>
            <select
              className={fieldClass}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            >
              <option value="active">Solo activos</option>
              <option value="inactive">Solo inactivos</option>
              <option value="all">Todos</option>
            </select>
          </label>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={debtOnly}
              onChange={(e) => setDebtOnly(e.target.checked)}
            />
            Solo con saldo
          </label>
          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => {
                setStatusFilter("active");
                setDebtOnly(false);
              }}
            >
              Limpiar filtros
            </Button>
          </div>
        </div>
      )}

      <p className="shrink-0 text-xs text-muted-foreground">
        Deuda en esta página:{" "}
        <span className="font-medium tabular-nums text-foreground">${money(debtListed)}</span>
      </p>

      {listQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {mutationMessage(listQuery.error, "No se pudieron cargar los proveedores.")}
        </div>
      )}

      {/* Mobile */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:hidden">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
          {listBooting && <SkeletonLines rows={5} />}
          {!listBooting && suppliers.length === 0 && (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              No hay proveedores con esos criterios.
            </p>
          )}
          {suppliers.map((s) => (
            <button
              key={s.id}
              type="button"
              className="w-full rounded-xl border border-border bg-card p-3.5 text-left shadow-sm"
              onClick={() => setSelectedId(s.id)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{s.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {s.code}
                    {s.phone ? ` · ${s.phone}` : ""}
                  </p>
                </div>
                {statusFilter !== "active" && (
                  <span
                    className={cn(
                      "shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium",
                      s.isActive ? "bg-accent/15 text-accent" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {s.isActive ? "Activo" : "Inactivo"}
                  </span>
                )}
              </div>
              <p
                className={cn(
                  "mt-3 text-right font-semibold tabular-nums",
                  s.currentBalance > 0 && "text-destructive",
                )}
              >
                ${money(s.currentBalance)}
              </p>
            </button>
          ))}
        </div>
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          total={total}
          label={total === 1 ? "proveedor" : "proveedores"}
          onPageChange={setPage}
          compact
          className="mt-2 rounded-xl border border-border"
        />
      </div>

      {/* Desktop */}
      <section className="hidden min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:flex">
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
              <tr>
                <th className="px-4 py-2.5 font-medium">Código</th>
                <th className="px-4 py-2.5 font-medium">Nombre</th>
                <th className="px-4 py-2.5 font-medium">Teléfono</th>
                <th className="px-4 py-2.5 font-medium text-right">Saldo</th>
                <th className="px-4 py-2.5 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {listBooting && <SkeletonTableRows cols={5} rows={8} />}
              {!listBooting && suppliers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-14 text-center text-sm text-muted-foreground">
                    No hay proveedores con esos criterios.
                  </td>
                </tr>
              )}
              {suppliers.map((s) => (
                <SupplierRow
                  key={s.id}
                  supplier={s}
                  selected={s.id === selectedId}
                  showStatus={statusFilter !== "active"}
                  onSelect={() => setSelectedId(s.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          total={total}
          label={total === 1 ? "proveedor" : "proveedores"}
          onPageChange={setPage}
        />
      </section>

      {/* Detalle proveedor */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => {
          setSelectedId(null);
          setPayOpen(false);
          setAdjustOpen(false);
          setEditOpen(false);
        }}
        title={detail?.name ?? "Proveedor"}
        size="2xl"
        headerExtra={
          detail ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">{detail.code}</span>
              <span
                className={cn(
                  "inline-flex rounded-md px-2 py-0.5 text-xs font-medium",
                  detail.isActive
                    ? "bg-accent/15 text-accent"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {detail.isActive ? "Activo" : "Inactivo"}
              </span>
              <span
                className={cn(
                  "inline-flex rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums",
                  detail.currentBalance > 0
                    ? "bg-destructive/10 text-destructive"
                    : "bg-muted text-foreground",
                )}
              >
                ${money(detail.currentBalance)}
              </span>
            </div>
          ) : undefined
        }
        footer={
          detail ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setSelectedId(null)}>
                Cerrar
              </Button>
              {canEdit && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      detail.isActive &&
                        "border-destructive/40 text-destructive hover:bg-destructive/10",
                    )}
                    disabled={toggleMutation.isPending}
                    onClick={() =>
                      toggleMutation.mutate({
                        id: detail.id,
                        isActive: !detail.isActive,
                      })
                    }
                  >
                    {detail.isActive ? "Desactivar" : "Activar"}
                  </Button>
                  <Button type="button" variant="outline" onClick={openEdit}>
                    Editar
                  </Button>
                  <Button type="button" variant="outline" onClick={openAdjust}>
                    Ajuste
                  </Button>
                  <Button
                    type="button"
                    disabled={detail.currentBalance <= 0}
                    onClick={openPay}
                  >
                    Pagar
                  </Button>
                </>
              )}
            </div>
          ) : undefined
        }
      >
        {detailQuery.isLoading && !detail && <SkeletonLines rows={4} />}
        {detailQuery.isError && (
          <p className="text-sm text-destructive">
            {mutationMessage(detailQuery.error, "No se pudo cargar el proveedor.")}
          </p>
        )}
        {detail && (
          <div className="space-y-6">
            <DetailSection title="Datos">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <DetailField label="Teléfono">{detail.phone || "—"}</DetailField>
                <DetailField label="Documento">{detail.document || "—"}</DetailField>
                <DetailField label="Email">{detail.email || "—"}</DetailField>
                <DetailField label="Saldo">
                  <span
                    className={cn(
                      "tabular-nums",
                      detail.currentBalance > 0 && "text-destructive",
                    )}
                  >
                    ${money(detail.currentBalance)}
                  </span>
                </DetailField>
                <DetailField label="Alta">{formatDt(detail.createdAt)}</DetailField>
                {detail.notes && (
                  <DetailField label="Notas" className="sm:col-span-2 lg:col-span-3">
                    {detail.notes}
                  </DetailField>
                )}
              </div>
            </DetailSection>

            <div className="space-y-3">
              <div className="inline-flex rounded-xl border border-border bg-muted/30 p-1">
                <button
                  type="button"
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-sm font-medium transition",
                    detailTab === "ledger"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => setDetailTab("ledger")}
                >
                  Cuenta corriente
                </button>
                <button
                  type="button"
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-sm font-medium transition",
                    detailTab === "purchases"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => setDetailTab("purchases")}
                >
                  Compras
                </button>
              </div>

              {detailTab === "ledger" && (
                <div className="overflow-hidden rounded-xl border border-border">
                  <div className="max-h-[320px] overflow-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase text-muted-foreground backdrop-blur-sm">
                        <tr>
                          <th className="px-3 py-2 font-medium">Tipo</th>
                          <th className="px-3 py-2 text-right font-medium">Monto</th>
                          <th className="px-3 py-2 text-right font-medium">Saldo</th>
                          <th className="px-3 py-2 font-medium">Fecha</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedLedger.map((m) => (
                          <tr key={m.id} className="border-t border-border">
                            <td className="px-3 py-2">
                              {SUPPLIER_LEDGER_LABELS[m.type as SupplierLedgerType] ??
                                m.type}
                              {m.reason && (
                                <div className="text-xs text-muted-foreground">{m.reason}</div>
                              )}
                            </td>
                            <td
                              className={cn(
                                "px-3 py-2 text-right font-medium tabular-nums",
                                m.amount > 0 && "text-destructive",
                              )}
                            >
                              ${money(m.amount)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              ${money(m.balanceAfter)}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">
                              {formatDt(m.createdAt)}
                            </td>
                          </tr>
                        ))}
                        {ledgerRows.length === 0 && (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-3 py-10 text-center text-sm text-muted-foreground"
                            >
                              Sin movimientos.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <ListPagination
                    page={safeLedgerPage}
                    totalPages={ledgerTotalPages}
                    total={ledgerRows.length}
                    label={ledgerRows.length === 1 ? "movimiento" : "movimientos"}
                    onPageChange={setLedgerPage}
                    compact
                  />
                </div>
              )}

              {detailTab === "purchases" && (
                <div className="overflow-hidden rounded-xl border border-border">
                  <div className="max-h-[320px] overflow-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase text-muted-foreground backdrop-blur-sm">
                        <tr>
                          <th className="px-3 py-2 font-medium">Número</th>
                          <th className="px-3 py-2 font-medium">Estado</th>
                          <th className="px-3 py-2 text-right font-medium">Total</th>
                          <th className="px-3 py-2 font-medium">Fecha</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedPurchases.map((p) => (
                          <tr key={p.id} className="border-t border-border">
                            <td className="px-3 py-2 font-mono text-xs">{p.number}</td>
                            <td className="px-3 py-2">
                              <span
                                className={cn(
                                  "inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium",
                                  statusBadgeClass(p.status),
                                )}
                              >
                                {PURCHASE_STATUS_LABELS[p.status as PurchaseStatus] ??
                                  p.status}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              ${money(p.total)}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">
                              {formatDt(p.createdAt)}
                            </td>
                          </tr>
                        ))}
                        {purchaseRows.length === 0 && (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-3 py-10 text-center text-sm text-muted-foreground"
                            >
                              Sin compras asociadas.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <ListPagination
                    page={safePurchasesPage}
                    totalPages={purchasesTotalPages}
                    total={purchaseRows.length}
                    label={purchaseRows.length === 1 ? "compra" : "compras"}
                    onPageChange={setPurchasesPage}
                    compact
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nuevo proveedor"
        size="lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form="supplier-create-form"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Guardando…" : "Guardar proveedor"}
            </Button>
          </div>
        }
      >
        <form
          id="supplier-create-form"
          className="space-y-4"
          onSubmit={(e) => submitSupplierForm(e, "create")}
        >
          {supplierFields}
        </form>
      </Modal>

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Editar proveedor"
        nested
        size="lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form="supplier-edit-form"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? "Guardando…" : "Guardar cambios"}
            </Button>
          </div>
        }
      >
        <form
          id="supplier-edit-form"
          className="space-y-4"
          onSubmit={(e) => submitSupplierForm(e, "edit")}
        >
          {supplierFields}
        </form>
      </Modal>

      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Pagar a proveedor"
        description={
          detail ? `Saldo actual: $${money(detail.currentBalance)}` : undefined
        }
        nested
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={payMutation.isPending || !payForm.amount}
              onClick={() => payMutation.mutate()}
            >
              {payMutation.isPending ? "Confirmando…" : "Confirmar pago"}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Monto</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                $
              </span>
              <input
                className={cn(fieldClass, "pl-7 text-lg font-semibold tabular-nums")}
                inputMode="numeric"
                value={payForm.amount}
                onChange={(e) =>
                  setPayForm((f) => ({ ...f, amount: formatMoneyTyping(e.target.value) }))
                }
                placeholder="0,00"
              />
            </div>
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Medio de pago</span>
            <select
              className={fieldClass}
              value={payForm.paymentMethodCode}
              onChange={(e) =>
                setPayForm((f) => ({ ...f, paymentMethodCode: e.target.value }))
              }
            >
              <option value="TRANSFER">Transferencia</option>
              <option value="CASH">Efectivo</option>
              <option value="MERCADOPAGO">Mercado Pago</option>
              <option value="DEBIT">Débito</option>
              <option value="CREDIT">Crédito</option>
            </select>
          </label>
          {payForm.paymentMethodCode === "CASH" && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={payForm.registerInCash}
                onChange={(e) =>
                  setPayForm((f) => ({ ...f, registerInCash: e.target.checked }))
                }
              />
              Registrar egreso en caja abierta
            </label>
          )}
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Notas</span>
            <input
              className={fieldClass}
              value={payForm.notes}
              onChange={(e) => setPayForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </label>
        </div>
      </Modal>

      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title="Ajuste de saldo"
        description="Positivo aumenta lo que debemos; negativo lo reduce."
        nested
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setAdjustOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={
                adjMutation.isPending ||
                !adjForm.amount ||
                adjForm.reason.trim().length < 3
              }
              onClick={() => adjMutation.mutate()}
            >
              {adjMutation.isPending ? "Guardando…" : "Guardar ajuste"}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Monto (+/−)</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                $
              </span>
              <input
                className={cn(fieldClass, "pl-7 tabular-nums")}
                inputMode="decimal"
                value={adjForm.amount}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === "-" || raw === "") {
                    setAdjForm((f) => ({ ...f, amount: raw }));
                    return;
                  }
                  const negative = raw.trim().startsWith("-");
                  const formatted = formatMoneyTyping(raw.replace(/-/g, ""));
                  setAdjForm((f) => ({
                    ...f,
                    amount: negative && formatted ? `-${formatted}` : formatted,
                  }));
                }}
                placeholder="0,00"
              />
            </div>
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Motivo</span>
            <input
              className={fieldClass}
              value={adjForm.reason}
              onChange={(e) => setAdjForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="Mínimo 3 caracteres"
            />
          </label>
        </div>
      </Modal>
    </div>
  );
}

function SupplierRow({
  supplier,
  selected,
  showStatus,
  onSelect,
}: {
  supplier: SupplierDto;
  selected: boolean;
  showStatus: boolean;
  onSelect: () => void;
}) {
  return (
    <tr
      className={cn(
        "cursor-pointer border-t border-border transition-colors",
        selected ? "bg-primary/8" : "hover:bg-muted/40",
      )}
      onClick={onSelect}
    >
      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{supplier.code}</td>
      <td className="px-4 py-3 font-medium">{supplier.name}</td>
      <td className="px-4 py-3 text-muted-foreground">{supplier.phone || "—"}</td>
      <td
        className={cn(
          "px-4 py-3 text-right font-semibold tabular-nums",
          supplier.currentBalance > 0 && "text-destructive",
        )}
      >
        ${money(supplier.currentBalance)}
      </td>
      <td className="px-4 py-3">
        {showStatus ? (
          <span
            className={cn(
              "inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium",
              supplier.isActive
                ? "bg-accent/15 text-accent"
                : "bg-muted text-muted-foreground",
            )}
          >
            {supplier.isActive ? "Activo" : "Inactivo"}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Activo</span>
        )}
      </td>
    </tr>
  );
}
