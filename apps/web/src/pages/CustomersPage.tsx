import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Filter, Search } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { CUSTOMER_LEDGER_LABELS, type CustomerLedgerType } from "@cabana/shared";
import { Button } from "@/components/ui/button";
import { ListPagination } from "@/components/ui/list-pagination";
import { Modal } from "@/components/ui/modal";
import { SkeletonLines, SkeletonTableRows } from "@/components/ui/skeleton";
import { formatMoneyTyping, parseMoneyInput } from "@/lib/input-format";
import { openWhatsappUrl } from "@/lib/ticket";
import { cn } from "@/lib/utils";
import { ApiClientError } from "@/services/api";
import {
  adjustCustomer,
  composeCustomerWhatsapp,
  createCustomer,
  getCustomer,
  getCustomers,
  payCustomer,
  updateCustomer,
  type CustomerDto,
} from "@/services/customers";
import { useAuthStore } from "@/stores/auth-store";
import { askText } from "@/stores/input-dialog-store";
import { toast } from "@/stores/toast-store";

const PAGE_SIZE = 15;
const DETAIL_PAGE_SIZE = 8;

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

type StatusFilter = "active" | "inactive" | "all";
type DetailTab = "ledger" | "sales";

const emptyForm = {
  name: "",
  phone: "",
  email: "",
  document: "",
  notes: "",
  creditEnabled: true,
  creditLimit: "",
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

export function CustomersPage() {
  const queryClient = useQueryClient();
  const canCreate = useAuthStore((s) => s.hasPermission("customers:create"));
  const canEdit = useAuthStore((s) => s.hasPermission("customers:edit"));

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
  const [detailTab, setDetailTab] = useState<DetailTab>("ledger");
  const [ledgerPage, setLedgerPage] = useState(1);
  const [salesPage, setSalesPage] = useState(1);

  const [form, setForm] = useState(emptyForm);
  const [payForm, setPayForm] = useState({
    amount: "",
    paymentMethodCode: "CASH",
    notes: "",
    registerInCash: true,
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
    setSalesPage(1);
    setDetailTab("ledger");
  }, [selectedId]);

  const listQuery = useQuery({
    queryKey: ["customers", debouncedQ, debtOnly, statusFilter, page],
    queryFn: () =>
      getCustomers({
        q: debouncedQ || undefined,
        withBalanceOnly: debtOnly || undefined,
        status: statusFilter,
        page,
        limit: PAGE_SIZE,
      }),
  });

  const detailQuery = useQuery({
    queryKey: ["customer", selectedId],
    queryFn: () => getCustomer(selectedId!),
    enabled: Boolean(selectedId),
  });

  const customers = useMemo(() => listQuery.data?.data ?? [], [listQuery.data?.data]);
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

  const salesRows = detail?.sales ?? [];
  const salesTotalPages = Math.max(1, Math.ceil(salesRows.length / DETAIL_PAGE_SIZE));
  const safeSalesPage = Math.min(salesPage, salesTotalPages);
  const pagedSales = salesRows.slice(
    (safeSalesPage - 1) * DETAIL_PAGE_SIZE,
    safeSalesPage * DETAIL_PAGE_SIZE,
  );

  const invalidate = async (id?: string) => {
    await queryClient.invalidateQueries({ queryKey: ["customers"] });
    if (id) await queryClient.invalidateQueries({ queryKey: ["customer", id] });
    await queryClient.invalidateQueries({ queryKey: ["cash-shift"] });
    await queryClient.invalidateQueries({ queryKey: ["customers-pos"] });
  };

  const createMutation = useMutation({
    mutationFn: createCustomer,
    onSuccess: async (res) => {
      setCreateOpen(false);
      setForm(emptyForm);
      setSelectedId(res.data.id);
      toast.success("Cliente creado");
      await invalidate(res.data.id);
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo crear el cliente")),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Parameters<typeof updateCustomer>[1] }) =>
      updateCustomer(id, input),
    onSuccess: async (_r, vars) => {
      setEditOpen(false);
      toast.success("Cliente actualizado");
      await invalidate(vars.id);
    },
    onError: (error) =>
      toast.error(mutationMessage(error, "No se pudo actualizar el cliente")),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateCustomer(id, { isActive }),
    onSuccess: async (_r, vars) => {
      toast.success(vars.isActive ? "Cliente activado" : "Cliente desactivado");
      await invalidate(vars.id);
    },
    onError: (error) =>
      toast.error(mutationMessage(error, "No se pudo cambiar el estado")),
  });

  const payMutation = useMutation({
    mutationFn: () =>
      payCustomer(selectedId!, {
        amount: parseMoneyInput(payForm.amount),
        paymentMethodCode: payForm.paymentMethodCode,
        notes: payForm.notes || null,
        registerInCash: payForm.registerInCash,
      }),
    onSuccess: async () => {
      setPayOpen(false);
      setPayForm({ amount: "", paymentMethodCode: "CASH", notes: "", registerInCash: true });
      toast.success("Cobro registrado");
      await invalidate(selectedId ?? undefined);
    },
    onError: (error) => toast.error(mutationMessage(error, "No se pudo registrar el cobro")),
  });

  const adjMutation = useMutation({
    mutationFn: () =>
      adjustCustomer(selectedId!, {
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

  const whatsappMutation = useMutation({
    mutationFn: async (input: { id: string; templateCode?: "DEBT" | "THANKS" }) => {
      const first = await composeCustomerWhatsapp(input.id, {
        templateCode: input.templateCode,
      });
      if (first.data.missingPhone || !first.data.waUrl) {
        const entered = await askText({
          title: "Teléfono de WhatsApp",
          description: "El cliente no tiene teléfono cargado. Ingresalo para armar el mensaje.",
          label: "Teléfono del cliente",
          placeholder: "Ej. 3815550000",
          required: true,
          minLength: 6,
          maxLength: 40,
          confirmLabel: "Continuar",
        });
        if (!entered) throw new Error("Cancelado");
        return composeCustomerWhatsapp(input.id, {
          phone: entered,
          templateCode: input.templateCode,
        });
      }
      return first;
    },
    onSuccess: (res) => {
      if (res.data.waUrl) openWhatsappUrl(res.data.waUrl);
    },
    onError: (error) => {
      if (error instanceof Error && error.message === "Cancelado") return;
      toast.error(mutationMessage(error, "No se pudo abrir WhatsApp"));
    },
  });

  const debtListed = useMemo(
    () => customers.reduce((s, c) => s + Math.max(0, c.currentBalance), 0),
    [customers],
  );

  function openCreate() {
    setForm(emptyForm);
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
      creditEnabled: detail.creditEnabled,
      creditLimit:
        detail.creditLimit != null
          ? detail.creditLimit.toLocaleString("es-AR", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })
          : "",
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
      paymentMethodCode: "CASH",
      notes: "",
      registerInCash: true,
    });
    payMutation.reset();
    setPayOpen(true);
  }

  function openAdjust() {
    setAdjForm({ amount: "", reason: "" });
    adjMutation.reset();
    setAdjustOpen(true);
  }

  function clearFilters() {
    setStatusFilter("active");
    setDebtOnly(false);
  }

  function submitCreate(e: FormEvent) {
    e.preventDefault();
    createMutation.mutate({
      name: form.name,
      phone: form.phone || null,
      email: form.email || null,
      document: form.document || null,
      notes: form.notes || null,
      creditEnabled: form.creditEnabled,
      creditLimit: form.creditLimit === "" ? null : parseMoneyInput(form.creditLimit),
    });
  }

  function submitEdit(e: FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    updateMutation.mutate({
      id: selectedId,
      input: {
        name: form.name,
        phone: form.phone || null,
        email: form.email || null,
        document: form.document || null,
        notes: form.notes || null,
        creditEnabled: form.creditEnabled,
        creditLimit: form.creditLimit === "" ? null : parseMoneyInput(form.creditLimit),
      },
    });
  }

  const formFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block space-y-1.5 sm:col-span-2">
        <span className="text-sm font-medium">Nombre *</span>
        <input
          className={fieldClass}
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          required
          placeholder="Nombre del cliente"
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Teléfono</span>
        <input
          className={fieldClass}
          value={form.phone}
          onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
          placeholder="Ej. 11 2345-6789"
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Documento</span>
        <input
          className={fieldClass}
          value={form.document}
          onChange={(e) => setForm((f) => ({ ...f, document: e.target.value }))}
          placeholder="DNI / CUIT"
        />
      </label>
      <label className="block space-y-1.5 sm:col-span-2">
        <span className="text-sm font-medium">Email</span>
        <input
          className={fieldClass}
          type="email"
          value={form.email}
          onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
          placeholder="opcional"
        />
      </label>
      <label className="block space-y-1.5 sm:col-span-2">
        <span className="text-sm font-medium">Límite de crédito</span>
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
            $
          </span>
          <input
            className={cn(fieldClass, "pl-7 tabular-nums")}
            inputMode="numeric"
            value={form.creditLimit}
            onChange={(e) =>
              setForm((f) => ({ ...f, creditLimit: formatMoneyTyping(e.target.value) }))
            }
            placeholder="Vacío = sin límite"
          />
        </div>
      </label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-input"
          checked={form.creditEnabled}
          onChange={(e) => setForm((f) => ({ ...f, creditEnabled: e.target.checked }))}
        />
        Habilitar cuenta corriente
      </label>
      <label className="block space-y-1.5 sm:col-span-2">
        <span className="text-sm font-medium">Notas</span>
        <textarea
          className="min-h-20 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30"
          value={form.notes}
          onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
          placeholder="Observaciones"
        />
      </label>
    </div>
  );

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col gap-3 overflow-hidden">
      <header className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
            Clientes
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Cuenta corriente, cobranzas y estado de cuenta.
          </p>
        </div>
        {canCreate && (
          <Button type="button" className="w-full sm:w-auto" onClick={openCreate}>
            Nuevo cliente
          </Button>
        )}
      </header>

      {listQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {listQuery.error instanceof ApiClientError
            ? listQuery.error.message
            : "No se pudieron cargar los clientes."}
        </div>
      )}

      <div className="shrink-0 space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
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
            aria-expanded={filtersOpen}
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

        {filtersOpen && (
          <div className="grid gap-3 rounded-xl border border-border bg-card/70 p-3 sm:grid-cols-3">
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
              Solo con saldo deudor
            </label>
            <div className="flex items-end">
              <Button type="button" variant="outline" className="w-full" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            </div>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Deuda en esta página:{" "}
          <span className="font-medium tabular-nums text-foreground">${money(debtListed)}</span>
        </p>
      </div>

      {/* Lista móvil */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:hidden">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
          {listBooting && <SkeletonLines rows={5} />}
          {!listBooting && customers.length === 0 && (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              No hay clientes con esos criterios.
            </p>
          )}
          {customers.map((customer) => (
            <button
              key={customer.id}
              type="button"
              className="w-full rounded-xl border border-border bg-card p-3.5 text-left shadow-sm transition-colors active:bg-muted/50"
              onClick={() => setSelectedId(customer.id)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">{customer.name}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {customer.code}
                    {customer.phone ? ` · ${customer.phone}` : ""}
                  </p>
                </div>
                {statusFilter !== "active" && (
                  <span
                    className={cn(
                      "shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium",
                      customer.isActive
                        ? "bg-accent/15 text-accent"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {customer.isActive ? "Activo" : "Inactivo"}
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-end justify-between gap-3 text-sm">
                <span className="text-xs text-muted-foreground">
                  CC {customer.creditEnabled ? "sí" : "no"}
                </span>
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    customer.currentBalance > 0 ? "text-destructive" : "text-foreground",
                  )}
                >
                  ${money(customer.currentBalance)}
                </span>
              </div>
            </button>
          ))}
        </div>
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          total={total}
          label={total === 1 ? "cliente" : "clientes"}
          onPageChange={setPage}
          compact
          className="mt-2 rounded-xl border border-border"
        />
      </div>

      {/* Tabla escritorio */}
      <section className="hidden min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:flex">
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
              <tr>
                <th className="px-4 py-2.5 font-medium">Código</th>
                <th className="px-4 py-2.5 font-medium">Nombre</th>
                <th className="px-4 py-2.5 font-medium">Teléfono</th>
                <th className="px-4 py-2.5 font-medium text-right">Saldo</th>
                <th className="px-4 py-2.5 font-medium">CC</th>
                <th className="px-4 py-2.5 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {listBooting && <SkeletonTableRows cols={6} rows={8} />}
              {!listBooting && customers.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-14 text-center text-sm text-muted-foreground"
                  >
                    No hay clientes con esos criterios.
                  </td>
                </tr>
              )}
              {customers.map((customer) => (
                <CustomerRow
                  key={customer.id}
                  customer={customer}
                  selected={customer.id === selectedId}
                  showStatus={statusFilter !== "active"}
                  onSelect={() => setSelectedId(customer.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          total={total}
          label={total === 1 ? "cliente" : "clientes"}
          onPageChange={setPage}
        />
      </section>

      {/* Modal detalle */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => {
          setSelectedId(null);
          setPayOpen(false);
          setAdjustOpen(false);
          setEditOpen(false);
        }}
        title={detail?.name ?? "Cliente"}
        size="2xl"
        headerExtra={
          detail ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">{detail.code}</span>
              <span
                className={cn(
                  "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
                  detail.isActive
                    ? "bg-accent/15 text-accent"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {detail.isActive ? "Activo" : "Inactivo"}
              </span>
              <span
                className={cn(
                  "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
                  detail.creditEnabled
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground",
                )}
              >
                CC {detail.creditEnabled ? "habilitada" : "off"}
              </span>
              <span
                className={cn(
                  "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums",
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
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                onClick={() => setSelectedId(null)}
              >
                Cerrar
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={whatsappMutation.isPending}
                onClick={() =>
                  whatsappMutation.mutate({
                    id: detail.id,
                    templateCode: detail.currentBalance > 0 ? "DEBT" : "THANKS",
                  })
                }
              >
                WhatsApp
              </Button>
              {canEdit && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      "w-full sm:w-auto",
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
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full sm:w-auto"
                    onClick={openEdit}
                  >
                    Editar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full sm:w-auto"
                    onClick={openAdjust}
                  >
                    Ajuste
                  </Button>
                  <Button
                    type="button"
                    className="w-full sm:w-auto"
                    disabled={detail.currentBalance <= 0}
                    onClick={openPay}
                  >
                    Cobrar
                  </Button>
                </>
              )}
            </div>
          ) : undefined
        }
      >
        {detailQuery.isLoading && !detail && (
          <div className="space-y-3">
            <SkeletonLines rows={4} />
          </div>
        )}
        {detailQuery.isError && (
          <p className="text-sm text-destructive">
            {mutationMessage(detailQuery.error, "No se pudo cargar el cliente.")}
          </p>
        )}
        {detail && (
          <div className="space-y-6">
            <DetailSection title="Datos">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <DetailField label="Teléfono">{detail.phone || "—"}</DetailField>
                <DetailField label="Documento">{detail.document || "—"}</DetailField>
                <DetailField label="Email">{detail.email || "—"}</DetailField>
                <DetailField label="Límite de crédito">
                  {detail.creditLimit != null ? `$${money(detail.creditLimit)}` : "Sin límite"}
                </DetailField>
                <DetailField label="Saldo actual">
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
                    detailTab === "sales"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => setDetailTab("sales")}
                >
                  Ventas
                </button>
              </div>

              {detailTab === "ledger" && (
                <div className="overflow-hidden rounded-xl border border-border">
                  <div className="max-h-[320px] overflow-auto overscroll-contain">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
                        <tr>
                          <th className="px-3 py-2 font-medium">Tipo</th>
                          <th className="px-3 py-2 font-medium text-right">Monto</th>
                          <th className="px-3 py-2 font-medium text-right">Saldo</th>
                          <th className="px-3 py-2 font-medium">Fecha</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedLedger.map((m) => (
                          <tr key={m.id} className="border-t border-border">
                            <td className="px-3 py-2">
                              {CUSTOMER_LEDGER_LABELS[m.type as CustomerLedgerType] ?? m.type}
                              {m.reason && (
                                <div className="text-xs text-muted-foreground">{m.reason}</div>
                              )}
                            </td>
                            <td
                              className={cn(
                                "px-3 py-2 text-right font-medium tabular-nums",
                                m.amount > 0 ? "text-destructive" : "",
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

              {detailTab === "sales" && (
                <div className="overflow-hidden rounded-xl border border-border">
                  <div className="max-h-[320px] overflow-auto overscroll-contain">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
                        <tr>
                          <th className="px-3 py-2 font-medium">Número</th>
                          <th className="px-3 py-2 font-medium">Estado</th>
                          <th className="px-3 py-2 font-medium text-right">Total</th>
                          <th className="px-3 py-2 font-medium">Fecha</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedSales.map((s) => (
                          <tr key={s.id} className="border-t border-border">
                            <td className="px-3 py-2 font-mono text-xs">{s.number}</td>
                            <td className="px-3 py-2 text-muted-foreground">{s.status}</td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              ${money(s.total)}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">
                              {formatDt(s.createdAt)}
                            </td>
                          </tr>
                        ))}
                        {salesRows.length === 0 && (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-3 py-10 text-center text-sm text-muted-foreground"
                            >
                              Sin ventas asociadas.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <ListPagination
                    page={safeSalesPage}
                    totalPages={salesTotalPages}
                    total={salesRows.length}
                    label={salesRows.length === 1 ? "venta" : "ventas"}
                    onPageChange={setSalesPage}
                    compact
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Modal crear */}
      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          createMutation.reset();
        }}
        title="Nuevo cliente"
        description="Alta rápida para cuenta corriente y ventas."
        size="lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => setCreateOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="customer-create-form"
              className="w-full sm:w-auto"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Guardando…" : "Guardar cliente"}
            </Button>
          </div>
        }
      >
        <form id="customer-create-form" className="space-y-4" onSubmit={submitCreate}>
          {formFields}
        </form>
      </Modal>

      {/* Modal editar */}
      <Modal
        open={editOpen}
        onClose={() => {
          setEditOpen(false);
          updateMutation.reset();
        }}
        title="Editar cliente"
        nested
        size="lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => setEditOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="customer-edit-form"
              className="w-full sm:w-auto"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? "Guardando…" : "Guardar cambios"}
            </Button>
          </div>
        }
      >
        <form id="customer-edit-form" className="space-y-4" onSubmit={submitEdit}>
          {formFields}
        </form>
      </Modal>

      {/* Modal cobro */}
      <Modal
        open={payOpen}
        onClose={() => {
          setPayOpen(false);
          payMutation.reset();
        }}
        title="Registrar cobro"
        description={detail ? `Saldo actual: $${money(detail.currentBalance)}` : undefined}
        nested
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => setPayOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={payMutation.isPending || !payForm.amount}
              onClick={() => payMutation.mutate()}
            >
              {payMutation.isPending ? "Confirmando…" : "Confirmar cobro"}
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
            <span className="text-sm font-medium">Medio de cobro</span>
            <select
              className={fieldClass}
              value={payForm.paymentMethodCode}
              onChange={(e) =>
                setPayForm((f) => ({ ...f, paymentMethodCode: e.target.value }))
              }
            >
              <option value="CASH">Efectivo</option>
              <option value="TRANSFER">Transferencia</option>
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
              Registrar ingreso en caja abierta
            </label>
          )}
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Notas</span>
            <input
              className={fieldClass}
              value={payForm.notes}
              onChange={(e) => setPayForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Opcional"
            />
          </label>
        </div>
      </Modal>

      {/* Modal ajuste */}
      <Modal
        open={adjustOpen}
        onClose={() => {
          setAdjustOpen(false);
          adjMutation.reset();
        }}
        title="Ajuste de saldo"
        description="Positivo aumenta la deuda; negativo la reduce."
        nested
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => setAdjustOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={
                adjMutation.isPending || !adjForm.amount || adjForm.reason.trim().length < 3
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
                  // Permite signo negativo al inicio + tipeo de dinero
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
              required
            />
          </label>
        </div>
      </Modal>
    </div>
  );
}

function CustomerRow({
  customer,
  selected,
  showStatus,
  onSelect,
}: {
  customer: CustomerDto;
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
      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{customer.code}</td>
      <td className="px-4 py-3 font-medium">{customer.name}</td>
      <td className="px-4 py-3 text-muted-foreground">{customer.phone || "—"}</td>
      <td
        className={cn(
          "px-4 py-3 text-right font-semibold tabular-nums",
          customer.currentBalance > 0 ? "text-destructive" : "",
        )}
      >
        ${money(customer.currentBalance)}
      </td>
      <td className="px-4 py-3 text-xs text-muted-foreground">
        {customer.creditEnabled ? "Sí" : "No"}
      </td>
      <td className="px-4 py-3">
        {showStatus ? (
          <span
            className={cn(
              "inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium",
              customer.isActive
                ? "bg-accent/15 text-accent"
                : "bg-muted text-muted-foreground",
            )}
          >
            {customer.isActive ? "Activo" : "Inactivo"}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Activo</span>
        )}
      </td>
    </tr>
  );
}
