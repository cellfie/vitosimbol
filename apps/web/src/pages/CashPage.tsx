import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  ClipboardList,
  History,
  Plus,
  Search,
  Store,
  Wallet,
} from "lucide-react";
import {
  CASH_MOVEMENT_LABELS,
  FULFILLMENT_STATUS_LABELS,
  MANUAL_CASH_MOVEMENT_TYPES,
  SALE_KIND_LABELS,
  SALE_PAYMENT_STATUS_LABELS,
  type CashMovementType,
  type FulfillmentStatus,
  type SaleKind,
  type SalePaymentStatus,
} from "@cabana/shared";
import { Button } from "@/components/ui/button";
import { ListPagination } from "@/components/ui/list-pagination";
import { Modal } from "@/components/ui/modal";
import { Skeleton, SkeletonLines, SkeletonTableRows } from "@/components/ui/skeleton";
import { ApiClientError } from "@/services/api";
import {
  closeCashShift,
  createCashMovement,
  getCashShift,
  getCashShifts,
  getOpenCashShift,
  openCashShift,
  type CashBrandBreakdown,
  type CashBrandMethodBreakdown,
  type CashPaymentMethodBreakdown,
  type CashShiftDetailDto,
} from "@/services/cash";
import { formatMoneyTyping, parseMoneyInput } from "@/lib/input-format";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

type Tab = "turno" | "historial";
type LedgerFilter =
  | "all"
  | "sales"
  | "movements"
  | "income"
  | "outflow"
  | "voids";

type LedgerRow = {
  id: string;
  at: string;
  kind: "movement" | "sale";
  category: string;
  badge: string;
  detail: string;
  amount: number | null;
  amountTone: "neutral" | "in" | "out";
  meta: string;
  filterKeys: LedgerFilter[];
  searchText: string;
  brandIds: string[];
  methodCodes: string[];
};

type DetailView =
  | { type: "cash" }
  | { type: "digital" }
  | { type: "methods" }
  | { type: "brand"; brandId: string }
  | { type: "brands" };

const LEDGER_PAGE_SIZE = 15;
const HISTORY_PAGE_SIZE = 12;
const HISTORY_DETAIL_PAGE_SIZE = 12;

type HistoryDetailTab = "resumen" | "actividad" | "arqueos";

const fieldClass =
  "w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

function money(n: number) {
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS" });
}

function moneyInputValue(n: number) {
  if (!Number.isFinite(n) || n < 0) return "";
  return n.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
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

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function saleStatusLabel(sale: CashShiftDetailDto["sales"][number]) {
  if (sale.status === "VOIDED") return "Anulada";
  if (sale.saleKind === "ORDER" && sale.fulfillmentStatus) {
    return (
      FULFILLMENT_STATUS_LABELS[sale.fulfillmentStatus as FulfillmentStatus] ??
      sale.fulfillmentStatus
    );
  }
  if (sale.status === "OPEN") return "Abierta";
  return "Completada";
}

function buildLedger(shift: CashShiftDetailDto): LedgerRow[] {
  const manualTypes = MANUAL_CASH_MOVEMENT_TYPES as readonly string[];
  const movementRows: LedgerRow[] = shift.movements.map((m) => {
    const type = m.type as CashMovementType;
    const isManual = manualTypes.includes(type);
    const isOut = m.amount < 0;
    const isVoid = type === "SALE_VOID_OUT";
    const isIncome =
      type === "OPENING" || type === "SALE_IN" || type === "CASH_IN" || m.amount > 0;
    // "Movimientos" = solo manuales (ingreso, egreso, retiro). No ventas ni fondo.
    const filterKeys: LedgerFilter[] = [];
    if (isManual) filterKeys.push("movements");
    if (isVoid) filterKeys.push("voids");
    if (isIncome && !isVoid) filterKeys.push("income");
    if (isOut || type === "CASH_OUT" || type === "WITHDRAWAL") filterKeys.push("outflow");
    // Movimientos de cajón / venta en efectivo se asocian a CASH para el filtro de medio.
    const methodCodes =
      type === "OPENING" ||
      type === "SALE_IN" ||
      type === "SALE_VOID_OUT" ||
      type === "CASH_IN" ||
      type === "CASH_OUT" ||
      type === "WITHDRAWAL"
        ? ["CASH"]
        : [];

    return {
      id: `mov-${m.id}`,
      at: m.createdAt,
      kind: "movement",
      category: isManual ? "Movimiento" : "Caja",
      badge: CASH_MOVEMENT_LABELS[type] ?? m.type,
      detail: m.reason || "—",
      amount: m.amount,
      amountTone: isOut || isVoid ? "out" : "in",
      meta: type,
      filterKeys,
      searchText: `${CASH_MOVEMENT_LABELS[type] ?? m.type} ${m.reason}`.toLowerCase(),
      brandIds: [],
      methodCodes,
    };
  });

  const saleRows: LedgerRow[] = shift.sales.map((s) => {
    const activePayments = s.payments.filter((p) => p.status !== "VOIDED");
    const methods = activePayments.map((p) => p.method.name).join(", ");
    const methodCodes = [
      ...new Set(activePayments.map((p) => p.method.code).filter(Boolean)),
    ];
    const brandNames = (s.brands ?? []).map((b) => b.brandName).join(" · ");
    const brandIds = (s.brands ?? []).map((b) => b.brandId);
    const kindLabel =
      SALE_KIND_LABELS[(s.saleKind as SaleKind) ?? "COUNTER"] ?? s.saleKind ?? "Venta";
    const isVoid = s.status === "VOIDED";
    const filterKeys: LedgerFilter[] = ["sales"];
    if (isVoid) filterKeys.push("voids");
    else filterKeys.push("income");

    return {
      id: `sale-${s.id}`,
      at: s.createdAt,
      kind: "sale",
      category: kindLabel,
      badge: isVoid ? "Venta anulada" : kindLabel,
      detail: [s.number, s.customerName, brandNames].filter(Boolean).join(" · ") || s.number,
      amount: isVoid ? -Math.abs(s.total) : s.total,
      amountTone: isVoid ? "out" : "in",
      meta: [
        saleStatusLabel(s),
        s.paymentStatus
          ? SALE_PAYMENT_STATUS_LABELS[s.paymentStatus as SalePaymentStatus] ??
            s.paymentStatus
          : null,
        methods || null,
      ]
        .filter(Boolean)
        .join(" · "),
      filterKeys,
      searchText:
        `${s.number} ${s.customerName ?? ""} ${brandNames} ${kindLabel} ${methods} ${methodCodes.join(" ")}`.toLowerCase(),
      brandIds,
      methodCodes,
    };
  });

  return [...movementRows, ...saleRows].sort(
    (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime(),
  );
}

const LEDGER_FILTERS: Array<{ id: LedgerFilter; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "sales", label: "Ventas" },
  { id: "movements", label: "Mov. manuales" },
  { id: "income", label: "Ingresos" },
  { id: "outflow", label: "Egresos" },
  { id: "voids", label: "Anulaciones" },
];

const filterSelectClass =
  "h-9 rounded-lg border border-input bg-background px-2.5 text-xs outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/25";

export function CashPage() {
  const queryClient = useQueryClient();
  const canOperate = useAuthStore((s) => s.hasPermission("cash:create"));
  const canAuthorize = useAuthStore((s) => s.hasPermission("cash:authorize"));

  const [tab, setTab] = useState<Tab>("turno");
  const [openForm, setOpenForm] = useState({
    openingFloat: moneyInputValue(1000),
    notes: "",
  });
  const [movementOpen, setMovementOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [detailView, setDetailView] = useState<DetailView | null>(null);
  const [movementForm, setMovementForm] = useState({
    type: "CASH_IN" as (typeof MANUAL_CASH_MOVEMENT_TYPES)[number],
    amount: "",
    reason: "",
  });
  const [closeForm, setCloseForm] = useState({
    countedCash: "",
    countedDigital: "",
    notes: "",
  });
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>("all");
  const [ledgerBrandId, setLedgerBrandId] = useState<string>("");
  const [ledgerMethodCode, setLedgerMethodCode] = useState<string>("");
  const [ledgerQuery, setLedgerQuery] = useState("");
  const [ledgerPage, setLedgerPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyShiftId, setHistoryShiftId] = useState<string | null>(null);
  const openFloatRef = useRef<HTMLInputElement>(null);
  const lastErrorRef = useRef<string | null>(null);

  const shiftQuery = useQuery({
    queryKey: ["cash-shift"],
    queryFn: getOpenCashShift,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  const historyQuery = useQuery({
    queryKey: ["cash-shifts", historyPage],
    queryFn: () =>
      getCashShifts({ page: historyPage, limit: HISTORY_PAGE_SIZE }),
    enabled: tab === "historial",
    placeholderData: (prev) => prev,
  });

  const shift = shiftQuery.data?.data ?? null;
  const shiftLoading = shiftQuery.isPending && !shiftQuery.data;

  const movementTypes = useMemo(
    () =>
      MANUAL_CASH_MOVEMENT_TYPES.filter((t) => t !== "WITHDRAWAL" || canAuthorize),
    [canAuthorize],
  );

  const paymentsByMethod = useMemo(() => shift?.paymentsByMethod ?? [], [shift?.paymentsByMethod]);
  const salesByBrand = shift?.salesByBrand ?? [];
  const paymentsByBrandMethod = shift?.paymentsByBrandMethod ?? [];
  const cashMethods = paymentsByMethod.filter((m) => m.isCash);
  const digitalMethods = paymentsByMethod.filter((m) => !m.isCash);

  const openOrders = shift?.openOrders ?? [];
  const openOrdersCount = shift?.summary.openOrdersCount ?? openOrders.length;
  const canCloseShift =
    openOrdersCount === 0 && (shift?.summary.openSalesCount ?? 0) === 0;

  const ledgerRows = useMemo(() => (shift ? buildLedger(shift) : []), [shift]);

  const methodFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of paymentsByMethod) map.set(m.code, m.name);
    for (const row of ledgerRows) {
      for (const code of row.methodCodes) {
        if (!map.has(code)) {
          const fromSale = shift?.sales
            .flatMap((s) => s.payments)
            .find((p) => p.method.code === code)?.method.name;
          map.set(code, fromSale ?? code);
        }
      }
    }
    return [...map.entries()]
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [paymentsByMethod, ledgerRows, shift]);

  const filteredLedger = useMemo(() => {
    const q = ledgerQuery.trim().toLowerCase();
    return ledgerRows.filter((row) => {
      if (ledgerFilter !== "all" && !row.filterKeys.includes(ledgerFilter)) {
        return false;
      }
      if (ledgerBrandId) {
        if (row.kind === "sale" && !row.brandIds.includes(ledgerBrandId)) return false;
        if (row.kind === "movement") return false;
      }
      if (ledgerMethodCode && !row.methodCodes.includes(ledgerMethodCode)) {
        return false;
      }
      if (q && !row.searchText.includes(q)) return false;
      return true;
    });
  }, [ledgerRows, ledgerFilter, ledgerQuery, ledgerBrandId, ledgerMethodCode]);

  const ledgerTotalPages = Math.max(
    1,
    Math.ceil(filteredLedger.length / LEDGER_PAGE_SIZE),
  );
  const safeLedgerPage = Math.min(ledgerPage, ledgerTotalPages);
  const pagedLedger = useMemo(() => {
    const start = (safeLedgerPage - 1) * LEDGER_PAGE_SIZE;
    return filteredLedger.slice(start, start + LEDGER_PAGE_SIZE);
  }, [filteredLedger, safeLedgerPage]);

  const historyMeta = historyQuery.data?.meta;
  const historyTotal = historyMeta?.total ?? historyQuery.data?.data.length ?? 0;
  const historyTotalPages = historyMeta?.totalPages ?? 1;

  const hasActiveLedgerFilters =
    ledgerFilter !== "all" ||
    Boolean(ledgerBrandId) ||
    Boolean(ledgerMethodCode) ||
    Boolean(ledgerQuery.trim());

  function clearLedgerFilters() {
    setLedgerFilter("all");
    setLedgerBrandId("");
    setLedgerMethodCode("");
    setLedgerQuery("");
    setLedgerPage(1);
  }

  useEffect(() => {
    setLedgerPage(1);
  }, [ledgerFilter, ledgerBrandId, ledgerMethodCode, ledgerQuery, shift?.id]);

  useEffect(() => {
    if (ledgerPage > ledgerTotalPages) setLedgerPage(ledgerTotalPages);
  }, [ledgerPage, ledgerTotalPages]);

  useEffect(() => {
    if (historyPage > historyTotalPages) setHistoryPage(historyTotalPages);
  }, [historyPage, historyTotalPages]);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["cash-shift"] }),
      queryClient.invalidateQueries({ queryKey: ["cash-shifts"] }),
      queryClient.invalidateQueries({ queryKey: ["pos-shift"] }),
      queryClient.invalidateQueries({ queryKey: ["pos-sales"] }),
    ]);
  };

  const openMutation = useMutation({
    mutationFn: openCashShift,
    onSuccess: async (res) => {
      setOpenForm({ openingFloat: moneyInputValue(1000), notes: "" });
      await invalidate();
      toast.success("Turno de caja abierto", {
        description: `Fondo inicial ${money(res.data.openingFloat)}`,
      });
    },
  });

  const movementMutation = useMutation({
    mutationFn: createCashMovement,
    onSuccess: async (res) => {
      setMovementOpen(false);
      setMovementForm({ type: "CASH_IN", amount: "", reason: "" });
      await invalidate();
      toast.success("Movimiento registrado", {
        description: `${CASH_MOVEMENT_LABELS[res.data.type as CashMovementType] ?? res.data.type} · ${money(res.data.amount)}`,
      });
    },
  });

  const closeMutation = useMutation({
    mutationFn: closeCashShift,
    onSuccess: async (res) => {
      setCloseOpen(false);
      setCloseForm({ countedCash: "", countedDigital: "", notes: "" });
      await invalidate();
      const cashDiff = res.data.difference ?? 0;
      const digitalDiff = res.data.digitalDifference ?? 0;
      const cashOk = Math.abs(cashDiff) < 0.001;
      const digitalOk = Math.abs(digitalDiff) < 0.001;
      toast.success("Turno cerrado", {
        description:
          cashOk && digitalOk
            ? "Efectivo y virtual cuadrados."
            : [
                !cashOk ? `Efectivo ${money(cashDiff)}` : null,
                !digitalOk ? `Virtual ${money(digitalDiff)}` : null,
              ]
                .filter(Boolean)
                .join(" · "),
      });
    },
  });

  const mutationError =
    openMutation.error || movementMutation.error || closeMutation.error;

  useEffect(() => {
    if (!(mutationError instanceof ApiClientError)) {
      lastErrorRef.current = null;
      return;
    }
    if (lastErrorRef.current === mutationError.message) return;
    lastErrorRef.current = mutationError.message;
    toast.error(mutationError.message);
  }, [mutationError]);

  useEffect(() => {
    if (!shiftLoading && !shift && tab === "turno") {
      const t = window.setTimeout(() => openFloatRef.current?.focus(), 80);
      return () => window.clearTimeout(t);
    }
  }, [shiftLoading, shift, tab]);

  function submitOpen() {
    if (!canOperate) return;
    const openingFloat = parseMoneyInput(openForm.openingFloat);
    if (openingFloat < 0) {
      toast.warning("El fondo inicial no puede ser negativo.");
      return;
    }
    openMutation.mutate({
      openingFloat,
      notes: openForm.notes.trim() || null,
    });
  }

  function submitMovement() {
    const amount = parseMoneyInput(movementForm.amount);
    if (amount <= 0) {
      toast.warning("Ingresá un monto mayor a 0.");
      return;
    }
    if (movementForm.reason.trim().length < 3) {
      toast.warning("El motivo debe tener al menos 3 caracteres.");
      return;
    }
    movementMutation.mutate({
      type: movementForm.type,
      amount,
      reason: movementForm.reason.trim(),
    });
  }

  function openCloseModal() {
    if (!shift) return;
    setCloseForm({
      countedCash: "",
      countedDigital: "",
      notes: "",
    });
    setCloseOpen(true);
  }

  function submitClose() {
    if (!canCloseShift) {
      toast.warning("Terminá los pedidos abiertos antes de cerrar caja.");
      return;
    }
    const countedCash = parseMoneyInput(closeForm.countedCash);
    const countedDigital = parseMoneyInput(closeForm.countedDigital);
    if (closeForm.countedCash.trim() === "" || countedCash < 0) {
      toast.warning("Ingresá el efectivo contado.");
      return;
    }
    if (closeForm.countedDigital.trim() === "" || countedDigital < 0) {
      toast.warning("Ingresá el saldo virtual verificado.");
      return;
    }
    closeMutation.mutate({
      countedCash,
      countedDigital,
      notes: closeForm.notes.trim() || null,
    });
  }

  const expectedDigitalClose = shift?.summary.expectedDigital ?? 0;
  const closeDiff =
    shift && closeForm.countedCash.trim()
      ? parseMoneyInput(closeForm.countedCash) - shift.summary.expectedCash
      : null;
  const closeDigitalDiff =
    shift && closeForm.countedDigital.trim()
      ? parseMoneyInput(closeForm.countedDigital) - expectedDigitalClose
      : null;

  const detailTitle = detailView
    ? detailView.type === "cash"
      ? "Ventas en efectivo"
      : detailView.type === "digital"
        ? "Ventas virtuales"
        : detailView.type === "methods"
          ? "Cobros por medio de pago"
          : detailView.type === "brands"
            ? "Ventas por marca"
            : salesByBrand.find((b) => b.brandId === detailView.brandId)?.brandName ??
              "Detalle de marca"
    : "";

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col gap-3 overflow-hidden">
      <header className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
            Caja
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Control del turno por medios de pago y marcas.
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-border bg-card p-1 shadow-sm">
          <button
            type="button"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition",
              tab === "turno"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
            onClick={() => setTab("turno")}
          >
            <Wallet className="h-3.5 w-3.5" />
            Turno actual
          </button>
          <button
            type="button"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition",
              tab === "historial"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
            onClick={() => setTab("historial")}
          >
            <History className="h-3.5 w-3.5" />
            Historial
          </button>
        </div>
      </header>

      {tab === "turno" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {shiftLoading && <ShiftSkeleton />}

          {!shiftLoading && !shift && (
            <section className="flex min-h-0 flex-1 items-center justify-center px-2">
              <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
                <div className="space-y-6">
                  <div className="space-y-1.5 text-center">
                    <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      Caja principal
                    </p>
                    <h2 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
                      Abrir turno
                    </h2>
                  </div>

                  {!canOperate ? (
                    <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
                      No tenés permiso para abrir caja. Pedile a un administrador.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">Fondo inicial</span>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">
                            $
                          </span>
                          <input
                            ref={openFloatRef}
                            inputMode="numeric"
                            className={cn(
                              fieldClass,
                              "h-12 pl-7 text-lg font-semibold tabular-nums",
                            )}
                            value={openForm.openingFloat}
                            onChange={(e) =>
                              setOpenForm((f) => ({
                                ...f,
                                openingFloat: formatMoneyTyping(e.target.value),
                              }))
                            }
                            placeholder="0,00"
                            aria-label="Fondo inicial"
                          />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Efectivo con el que arranca el turno.
                        </p>
                      </label>

                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">
                          Notas{" "}
                          <span className="font-normal text-muted-foreground">
                            (opcional)
                          </span>
                        </span>
                        <input
                          className={fieldClass}
                          value={openForm.notes}
                          onChange={(e) =>
                            setOpenForm((f) => ({ ...f, notes: e.target.value }))
                          }
                          placeholder="Ej. apertura mañana"
                          maxLength={255}
                        />
                      </label>

                      <Button
                        className="h-12 w-full text-base"
                        disabled={openMutation.isPending}
                        onClick={submitOpen}
                      >
                        {openMutation.isPending ? "Abriendo…" : "Abrir turno de caja"}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {shift && (
            <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
              <div className="shrink-0 space-y-2.5">
                <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <SummaryCard
                    label="Efectivo teórico"
                    value={money(shift.summary.expectedCash)}
                    hint={`Fondo ${money(shift.openingFloat)} · ${formatDt(shift.openedAt)}`}
                  />
                  <SummaryCard
                    label="Ventas en efectivo"
                    value={money(shift.summary.cashSales)}
                    hint={
                      cashMethods[0]
                        ? `${cashMethods[0].paymentsCount} cobro${cashMethods[0].paymentsCount === 1 ? "" : "s"}`
                        : "Sin cobros en efectivo"
                    }
                    onClick={() => setDetailView({ type: "cash" })}
                  />
                  <SummaryCard
                    label="Ventas virtuales"
                    value={money(shift.summary.digitalSales)}
                    hint={
                      digitalMethods.length > 0
                        ? digitalMethods.map((m) => m.name).join(" · ")
                        : "Transferencia, QR, tarjetas…"
                    }
                    onClick={() => setDetailView({ type: "digital" })}
                  />
                  <SummaryCard
                    label="Total cobrado"
                    value={money(
                      shift.summary.paidTotal ??
                        shift.summary.cashSales + shift.summary.digitalSales,
                    )}
                    hint={`${shift.summary.salesCount} venta${shift.summary.salesCount === 1 ? "" : "s"} · anuladas ${shift.summary.voidedSales}`}
                    onClick={() => setDetailView({ type: "methods" })}
                  />
                </section>

                {salesByBrand.length > 0 && (
                  <section className="grid gap-2 sm:grid-cols-2">
                    {salesByBrand.map((brand) => {
                      const methods = paymentsByBrandMethod.filter(
                        (r) => r.brandId === brand.brandId,
                      );
                      return (
                        <button
                          key={brand.brandId}
                          type="button"
                          onClick={() =>
                            setDetailView({ type: "brand", brandId: brand.brandId })
                          }
                          className="group rounded-xl border border-border bg-card px-3 py-2.5 text-left shadow-sm transition hover:border-primary/30 hover:shadow-md"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <Store className="h-3.5 w-3.5 text-primary" />
                                <p className="truncate text-sm font-medium tracking-tight">
                                  {brand.brandName}
                                </p>
                              </div>
                              <p className="mt-1 font-display text-xl font-semibold tabular-nums text-primary">
                                {money(brand.amount)}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                Cobrado {money(brand.paidAllocated)}
                                {methods.length > 0
                                  ? ` · ${methods.map((m) => m.methodName).join(", ")}`
                                  : ""}
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:text-primary" />
                          </div>
                        </button>
                      );
                    })}
                  </section>
                )}

                {openOrdersCount > 0 && (
                  <section className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-amber-950">
                          {openOrdersCount === 1
                            ? "Hay 1 pedido sin terminar"
                            : `Hay ${openOrdersCount} pedidos sin terminar`}
                          {" · "}
                          <span className="font-normal text-amber-900/80">
                            no se puede cerrar caja
                          </span>
                        </p>
                      </div>
                      <Button asChild size="sm" className="shrink-0">
                        <Link to="/pos?tab=orders">Ir a pedidos</Link>
                      </Button>
                    </div>
                  </section>
                )}

                {canOperate && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setMovementForm({ type: "CASH_IN", amount: "", reason: "" });
                        setMovementOpen(true);
                      }}
                    >
                      <Plus className="h-4 w-4" />
                      Movimiento
                    </Button>
                    <Button
                      size="sm"
                      disabled={!canCloseShift}
                      title={
                        !canCloseShift
                          ? "Terminá los pedidos abiertos antes de cerrar"
                          : undefined
                      }
                      onClick={openCloseModal}
                    >
                      <ClipboardList className="h-4 w-4" />
                      Cerrar caja
                    </Button>
                    {!canCloseShift && (
                      <Button asChild size="sm" variant="outline">
                        <Link to="/pos?tab=orders">Terminar pedidos</Link>
                      </Button>
                    )}
                  </div>
                )}
              </div>

              <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                <div className="shrink-0 space-y-2 border-b border-border bg-muted/25 px-3 py-2.5 sm:px-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="text-sm font-medium tracking-tight">
                        Actividad del turno
                      </h2>
                      <p className="text-[11px] text-muted-foreground">
                        {filteredLedger.length} de {ledgerRows.length}{" "}
                        {ledgerRows.length === 1 ? "registro" : "registros"}
                        {filteredLedger.length > LEDGER_PAGE_SIZE
                          ? ` · pág. ${safeLedgerPage}/${ledgerTotalPages}`
                          : ""}
                      </p>
                    </div>
                    <div className="relative w-full sm:max-w-xs">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <input
                        className={cn(fieldClass, "h-9 pl-9")}
                        value={ledgerQuery}
                        onChange={(e) => setLedgerQuery(e.target.value)}
                        placeholder="Buscar nº, motivo, cliente…"
                        aria-label="Buscar en actividad"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {LEDGER_FILTERS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setLedgerFilter(f.id)}
                          className={cn(
                            "shrink-0 rounded-full px-3 py-1 text-xs font-medium transition",
                            ledgerFilter === f.id
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        className={cn(filterSelectClass, "min-w-[9.5rem]")}
                        value={ledgerMethodCode}
                        onChange={(e) => setLedgerMethodCode(e.target.value)}
                        aria-label="Filtrar por medio de pago"
                      >
                        <option value="">Todos los medios</option>
                        {methodFilterOptions.map((m) => (
                          <option key={m.code} value={m.code}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      <select
                        className={cn(filterSelectClass, "min-w-[9rem]")}
                        value={ledgerBrandId}
                        onChange={(e) => setLedgerBrandId(e.target.value)}
                        aria-label="Filtrar por marca"
                      >
                        <option value="">Todas las marcas</option>
                        {salesByBrand.map((b) => (
                          <option key={b.brandId} value={b.brandId}>
                            {b.brandName}
                          </option>
                        ))}
                      </select>
                      {hasActiveLedgerFilters && (
                        <button
                          type="button"
                          className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                          onClick={clearLedgerFilters}
                        >
                          Limpiar
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="sticky top-0 z-10 bg-muted/95 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
                      <tr>
                        <th className="px-3 py-2.5 font-medium sm:px-4">Hora</th>
                        <th className="px-3 py-2.5 font-medium sm:px-4">Tipo</th>
                        <th className="px-3 py-2.5 font-medium sm:px-4">Detalle</th>
                        <th className="px-3 py-2.5 font-medium sm:px-4">Info</th>
                        <th className="px-3 py-2.5 text-right font-medium sm:px-4">
                          Monto
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedLedger.map((row) => (
                        <tr
                          key={row.id}
                          className="border-t border-border transition-colors hover:bg-muted/20"
                        >
                          <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground tabular-nums sm:px-4">
                            {formatTime(row.at)}
                          </td>
                          <td className="px-3 py-2.5 sm:px-4">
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
                          <td className="max-w-[16rem] truncate px-3 py-2.5 font-medium sm:max-w-[22rem] sm:px-4">
                            {row.detail}
                          </td>
                          <td className="max-w-[12rem] truncate px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
                            {row.meta}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-2.5 text-right font-display font-semibold tabular-nums sm:px-4",
                              row.amountTone === "out"
                                ? "text-destructive"
                                : row.amountTone === "in"
                                  ? "text-emerald-700"
                                  : "text-foreground",
                            )}
                          >
                            {row.amount == null ? "—" : money(row.amount)}
                          </td>
                        </tr>
                      ))}
                      {filteredLedger.length === 0 && (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-4 py-14 text-center text-sm text-muted-foreground"
                          >
                            {ledgerRows.length === 0
                              ? "Todavía no hay actividad en este turno."
                              : "Ningún registro coincide con el filtro."}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <ListPagination
                  page={safeLedgerPage}
                  totalPages={ledgerTotalPages}
                  total={filteredLedger.length}
                  label={filteredLedger.length === 1 ? "registro" : "registros"}
                  onPageChange={setLedgerPage}
                  compact
                />
              </section>
            </div>
          )}
        </div>
      )}

      {tab === "historial" && (
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <div className="shrink-0 border-b border-border bg-muted/25 px-4 py-3">
            <h2 className="font-medium tracking-tight">Historial de turnos</h2>
            <p className="text-xs text-muted-foreground">
              Tocá un turno para ver el detalle completo, movimientos y arqueo.
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
                <tr>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Apertura</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Estado</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Fondo</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Ef. contado</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Diff ef.</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Virt. contado</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Diff virt.</th>
                  <th className="px-3 py-2.5 text-right font-medium sm:px-4">Ventas</th>
                </tr>
              </thead>
              <tbody>
                {historyQuery.isPending && !historyQuery.data && (
                  <SkeletonTableRows rows={7} cols={8} />
                )}
                {(historyQuery.data?.data ?? []).map((row) => {
                  const diff = row.difference;
                  const digitalDiff = row.digitalDifference;
                  const selected = row.id === historyShiftId;
                  return (
                    <tr
                      key={row.id}
                      className={cn(
                        "cursor-pointer border-t border-border transition-colors",
                        selected ? "bg-primary/8" : "hover:bg-muted/30",
                      )}
                      onClick={() => setHistoryShiftId(row.id)}
                    >
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
                        {formatDt(row.openedAt)}
                        {row.closedAt ? (
                          <span className="mt-0.5 block">
                            Cierre {formatDt(row.closedAt)}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 sm:px-4">
                        <span
                          className={cn(
                            "inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                            row.status === "OPEN"
                              ? "bg-emerald-500/15 text-emerald-800"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          {row.status === "OPEN" ? "Abierto" : "Cerrado"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums sm:px-4">
                        {money(row.openingFloat)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums sm:px-4">
                        {row.countedCash != null ? money(row.countedCash) : "—"}
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          teór. {money(row.expectedCash)}
                        </span>
                      </td>
                      <td
                        className={cn(
                          "px-3 py-2.5 font-medium tabular-nums sm:px-4",
                          diff != null && Math.abs(diff) > 0.001
                            ? diff > 0
                              ? "text-emerald-700"
                              : "text-destructive"
                            : "text-muted-foreground",
                        )}
                      >
                        {diff != null ? money(diff) : "—"}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums sm:px-4">
                        {row.countedDigital != null ? money(row.countedDigital) : "—"}
                        {row.expectedDigital != null ? (
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">
                            teór. {money(row.expectedDigital)}
                          </span>
                        ) : null}
                      </td>
                      <td
                        className={cn(
                          "px-3 py-2.5 font-medium tabular-nums sm:px-4",
                          digitalDiff != null && Math.abs(digitalDiff) > 0.001
                            ? digitalDiff > 0
                              ? "text-emerald-700"
                              : "text-destructive"
                            : "text-muted-foreground",
                        )}
                      >
                        {digitalDiff != null ? money(digitalDiff) : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right sm:px-4">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="tabular-nums">{row.salesCount}</span>
                          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!historyQuery.isPending &&
                  (historyQuery.data?.data?.length ?? 0) === 0 && (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-14 text-center text-sm text-muted-foreground"
                      >
                        Sin turnos registrados.
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
          <ListPagination
            page={historyPage}
            totalPages={historyTotalPages}
            total={historyTotal}
            label={historyTotal === 1 ? "turno" : "turnos"}
            onPageChange={setHistoryPage}
          />
        </section>
      )}

      <HistoryShiftModal
        shiftId={historyShiftId}
        onClose={() => setHistoryShiftId(null)}
      />

      <Modal
        open={Boolean(detailView)}
        onClose={() => setDetailView(null)}
        title={detailTitle}
        description="Desglose para cuadrar el turno."
        size="lg"
        footer={
          <div className="flex justify-end">
            <Button variant="outline" onClick={() => setDetailView(null)}>
              Cerrar
            </Button>
          </div>
        }
      >
        {detailView && shift && (
          <BreakdownDetail
            view={detailView}
            cashMethods={cashMethods}
            digitalMethods={digitalMethods}
            allMethods={paymentsByMethod}
            brands={salesByBrand}
            brandMethods={paymentsByBrandMethod}
            expectedCash={shift.summary.expectedCash}
            openingFloat={shift.openingFloat}
          />
        )}
      </Modal>

      <Modal
        open={movementOpen}
        onClose={() => setMovementOpen(false)}
        title="Nuevo movimiento"
        description="Ingreso, egreso o retiro manual de efectivo."
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setMovementOpen(false)}>
              Cancelar
            </Button>
            <Button disabled={movementMutation.isPending} onClick={submitMovement}>
              {movementMutation.isPending ? "Guardando…" : "Registrar"}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Tipo</span>
            <select
              className={fieldClass}
              value={movementForm.type}
              onChange={(e) =>
                setMovementForm((f) => ({
                  ...f,
                  type: e.target.value as typeof f.type,
                }))
              }
            >
              {movementTypes.map((t) => (
                <option key={t} value={t}>
                  {CASH_MOVEMENT_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Monto</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                $
              </span>
              <input
                autoFocus
                inputMode="numeric"
                className={cn(fieldClass, "pl-7 font-semibold tabular-nums")}
                value={movementForm.amount}
                onChange={(e) =>
                  setMovementForm((f) => ({
                    ...f,
                    amount: formatMoneyTyping(e.target.value),
                  }))
                }
                placeholder="0,00"
              />
            </div>
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Motivo</span>
            <input
              className={fieldClass}
              value={movementForm.reason}
              onChange={(e) =>
                setMovementForm((f) => ({ ...f, reason: e.target.value }))
              }
              placeholder="Ej. pago delivery / cambio"
              maxLength={255}
            />
          </label>
        </div>
      </Modal>

      <Modal
        open={closeOpen}
        onClose={() => setCloseOpen(false)}
        title="Cerrar caja"
        description="Cuadre por medios y marcas, más arqueo de efectivo y saldo virtual."
        size="xl"
        footer={
          !canCloseShift ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setCloseOpen(false)}>
                Volver
              </Button>
              <Button asChild>
                <Link to="/pos?tab=orders" onClick={() => setCloseOpen(false)}>
                  Ir a pedidos
                </Link>
              </Button>
            </div>
          ) : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setCloseOpen(false)}>
                Cancelar
              </Button>
              <Button disabled={closeMutation.isPending} onClick={submitClose}>
                {closeMutation.isPending ? "Cerrando…" : "Confirmar cierre"}
              </Button>
            </div>
          )
        }
      >
        {shift && (
          <div className="space-y-4">
            {!canCloseShift ? (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
                <p className="text-sm font-medium text-amber-950">
                  Todavía hay pedidos o ventas abiertas en este turno.
                </p>
                <p className="mt-1 text-sm text-amber-900/80">
                  Terminálos o cancelalos antes de hacer el arqueo y cerrar.
                </p>
              </div>
            ) : (
              <>
                <section className="space-y-2">
                  <h3 className="text-sm font-medium">Cuadre por medio de pago</h3>
                  <p className="text-xs text-muted-foreground">
                    Verificá que cada medio coincida con lo que tenés en efectivo, transferencias
                    y apps.
                  </p>
                  <div className="overflow-hidden rounded-xl border border-border">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium">Medio</th>
                          <th className="px-3 py-2 text-left font-medium">Tipo</th>
                          <th className="px-3 py-2 text-right font-medium">Cobros</th>
                          <th className="px-3 py-2 text-right font-medium">Monto</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paymentsByMethod.map((m) => (
                          <tr key={m.code} className="border-t border-border">
                            <td className="px-3 py-2 font-medium">{m.name}</td>
                            <td className="px-3 py-2 text-xs text-muted-foreground">
                              {m.isCash ? "Efectivo" : "Virtual"}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                              {m.paymentsCount}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">
                              {money(m.amount)}
                            </td>
                          </tr>
                        ))}
                        {paymentsByMethod.length === 0 && (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-3 py-6 text-center text-muted-foreground"
                            >
                              Sin cobros confirmados en este turno.
                            </td>
                          </tr>
                        )}
                        {paymentsByMethod.length > 0 && (
                          <tr className="border-t border-border bg-muted/30">
                            <td className="px-3 py-2 font-medium" colSpan={3}>
                              Total cobrado
                            </td>
                            <td className="px-3 py-2 text-right font-display font-semibold tabular-nums">
                              {money(
                                shift.summary.paidTotal ??
                                  shift.summary.cashSales + shift.summary.digitalSales,
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                {salesByBrand.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="text-sm font-medium">Por marca</h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {salesByBrand.map((brand) => (
                        <div
                          key={brand.brandId}
                          className="rounded-xl border border-border bg-muted/15 px-3 py-2.5"
                        >
                          <p className="text-sm font-medium">{brand.brandName}</p>
                          <p className="mt-1 font-display text-lg font-semibold tabular-nums">
                            {money(brand.amount)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Cobrado {money(brand.paidAllocated)}
                          </p>
                          <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                            {paymentsByBrandMethod
                              .filter((r) => r.brandId === brand.brandId)
                              .map((r) => (
                                <li
                                  key={`${r.brandId}-${r.methodCode}`}
                                  className="flex justify-between gap-2"
                                >
                                  <span>{r.methodName}</span>
                                  <span className="tabular-nums text-foreground">
                                    {money(r.amount)}
                                  </span>
                                </li>
                              ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <section className="space-y-4 rounded-2xl border border-primary/20 bg-primary/[0.04] p-4">
                  <div>
                    <h3 className="text-sm font-medium">Arqueo de cierre</h3>
                    <p className="text-xs text-muted-foreground">
                      Indicá el efectivo físico y el saldo virtual verificado (transferencias, QR,
                      tarjetas, apps).
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <div>
                        <p className="text-sm font-medium">Efectivo contado</p>
                        <p className="text-xs text-muted-foreground">
                          Teórico:{" "}
                          <span className="font-medium text-foreground">
                            {money(shift.summary.expectedCash)}
                          </span>
                          {" "}(fondo + movimientos + ventas en efectivo)
                        </p>
                      </div>
                      <label className="block">
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                            $
                          </span>
                          <input
                            autoFocus
                            inputMode="numeric"
                            className={cn(
                              fieldClass,
                              "h-12 pl-7 text-lg font-semibold tabular-nums",
                            )}
                            value={closeForm.countedCash}
                            onChange={(e) =>
                              setCloseForm((f) => ({
                                ...f,
                                countedCash: formatMoneyTyping(e.target.value),
                              }))
                            }
                            placeholder="0,00"
                          />
                        </div>
                      </label>
                      {closeDiff != null && (
                        <DiffBadge
                          label="Efectivo"
                          diff={closeDiff}
                          squareLabel="Efectivo cuadrado"
                        />
                      )}
                    </div>

                    <div className="space-y-2">
                      <div>
                        <p className="text-sm font-medium">Saldo virtual</p>
                        <p className="text-xs text-muted-foreground">
                          Teórico:{" "}
                          <span className="font-medium text-foreground">
                            {money(expectedDigitalClose)}
                          </span>
                          {" "}(cobros no efectivo del turno)
                        </p>
                      </div>
                      <label className="block">
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                            $
                          </span>
                          <input
                            inputMode="numeric"
                            className={cn(
                              fieldClass,
                              "h-12 pl-7 text-lg font-semibold tabular-nums",
                            )}
                            value={closeForm.countedDigital}
                            onChange={(e) =>
                              setCloseForm((f) => ({
                                ...f,
                                countedDigital: formatMoneyTyping(e.target.value),
                              }))
                            }
                            placeholder="0,00"
                          />
                        </div>
                      </label>
                      {closeDigitalDiff != null && (
                        <DiffBadge
                          label="Virtual"
                          diff={closeDigitalDiff}
                          squareLabel="Virtual cuadrado"
                        />
                      )}
                    </div>
                  </div>

                  <label className="block space-y-1.5">
                    <span className="text-sm font-medium">
                      Notas de cierre{" "}
                      <span className="font-normal text-muted-foreground">
                        (requeridas si hay diferencia grande)
                      </span>
                    </span>
                    <input
                      className={fieldClass}
                      value={closeForm.notes}
                      onChange={(e) =>
                        setCloseForm((f) => ({ ...f, notes: e.target.value }))
                      }
                      placeholder="Observaciones del arqueo"
                      maxLength={255}
                    />
                  </label>
                </section>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function HistoryShiftModal({
  shiftId,
  onClose,
}: {
  shiftId: string | null;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<HistoryDetailTab>("resumen");
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>("all");
  const [ledgerBrandId, setLedgerBrandId] = useState("");
  const [ledgerMethodCode, setLedgerMethodCode] = useState("");
  const [ledgerQuery, setLedgerQuery] = useState("");
  const [ledgerPage, setLedgerPage] = useState(1);

  const detailQuery = useQuery({
    queryKey: ["cash-shift-detail", shiftId],
    queryFn: () => getCashShift(shiftId!),
    enabled: Boolean(shiftId),
  });

  const shift = detailQuery.data?.data ?? null;

  useEffect(() => {
    if (!shiftId) return;
    setTab("resumen");
    setLedgerFilter("all");
    setLedgerBrandId("");
    setLedgerMethodCode("");
    setLedgerQuery("");
    setLedgerPage(1);
  }, [shiftId]);

  const ledgerRows = useMemo(() => (shift ? buildLedger(shift) : []), [shift]);
  const paymentsByMethod = useMemo(() => shift?.paymentsByMethod ?? [], [shift?.paymentsByMethod]);
  const salesByBrand = shift?.salesByBrand ?? [];
  const paymentsByBrandMethod = shift?.paymentsByBrandMethod ?? [];

  const methodFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of paymentsByMethod) map.set(m.code, m.name);
    for (const row of ledgerRows) {
      for (const code of row.methodCodes) {
        if (!map.has(code)) {
          const fromSale = shift?.sales
            .flatMap((s) => s.payments)
            .find((p) => p.method.code === code)?.method.name;
          map.set(code, fromSale ?? code);
        }
      }
    }
    return [...map.entries()]
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [paymentsByMethod, ledgerRows, shift]);

  const filteredLedger = useMemo(() => {
    const q = ledgerQuery.trim().toLowerCase();
    return ledgerRows.filter((row) => {
      if (ledgerFilter !== "all" && !row.filterKeys.includes(ledgerFilter)) {
        return false;
      }
      if (ledgerBrandId) {
        if (row.kind === "sale" && !row.brandIds.includes(ledgerBrandId)) return false;
        if (row.kind === "movement") return false;
      }
      if (ledgerMethodCode && !row.methodCodes.includes(ledgerMethodCode)) {
        return false;
      }
      if (q && !row.searchText.includes(q)) return false;
      return true;
    });
  }, [ledgerRows, ledgerFilter, ledgerQuery, ledgerBrandId, ledgerMethodCode]);

  const ledgerTotalPages = Math.max(
    1,
    Math.ceil(filteredLedger.length / HISTORY_DETAIL_PAGE_SIZE),
  );
  const safeLedgerPage = Math.min(ledgerPage, ledgerTotalPages);
  const pagedLedger = useMemo(() => {
    const start = (safeLedgerPage - 1) * HISTORY_DETAIL_PAGE_SIZE;
    return filteredLedger.slice(start, start + HISTORY_DETAIL_PAGE_SIZE);
  }, [filteredLedger, safeLedgerPage]);

  useEffect(() => {
    setLedgerPage(1);
  }, [ledgerFilter, ledgerBrandId, ledgerMethodCode, ledgerQuery, shift?.id]);

  useEffect(() => {
    if (ledgerPage > ledgerTotalPages) setLedgerPage(ledgerTotalPages);
  }, [ledgerPage, ledgerTotalPages]);

  const hasActiveLedgerFilters =
    ledgerFilter !== "all" ||
    Boolean(ledgerBrandId) ||
    Boolean(ledgerMethodCode) ||
    Boolean(ledgerQuery.trim());

  const cashDiff = shift?.difference ?? null;
  const digitalDiff = shift?.digitalDifference ?? null;

  return (
    <Modal
      open={Boolean(shiftId)}
      onClose={onClose}
      title={shift ? `Turno · ${shift.register.name}` : "Detalle del turno"}
      size="3xl"
      bodyClassName="flex min-h-0 flex-col overflow-hidden p-0 sm:p-0"
      headerExtra={
        shift ? (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex rounded-md px-2 py-0.5 text-xs font-medium",
                shift.status === "OPEN"
                  ? "bg-emerald-500/15 text-emerald-800"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {shift.status === "OPEN" ? "Abierto" : "Cerrado"}
            </span>
            <span className="text-sm text-muted-foreground">
              Apertura {formatDt(shift.openedAt)}
              {shift.closedAt ? ` · Cierre ${formatDt(shift.closedAt)}` : ""}
            </span>
          </div>
        ) : undefined
      }
      footer={
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      }
    >
      {detailQuery.isPending && !shift && (
        <div className="space-y-3 p-4 sm:p-5">
          <SkeletonLines rows={5} />
        </div>
      )}

      {detailQuery.isError && (
        <p className="p-4 text-sm text-destructive sm:p-5">
          {detailQuery.error instanceof ApiClientError
            ? detailQuery.error.message
            : "No se pudo cargar el turno."}
        </p>
      )}

      {shift && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="shrink-0 border-b border-border px-4 py-3 sm:px-5">
            <div className="inline-flex rounded-xl border border-border bg-muted/30 p-1">
              {(
                [
                  { id: "resumen", label: "Resumen" },
                  { id: "actividad", label: "Actividad" },
                  { id: "arqueos", label: "Arqueos" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-sm font-medium transition",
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
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5 sm:py-5">
            {tab === "resumen" && (
              <div className="space-y-5">
                <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <SummaryCard
                    label="Fondo inicial"
                    value={money(shift.openingFloat)}
                    hint={shift.notes || undefined}
                  />
                  <SummaryCard
                    label="Efectivo teórico"
                    value={money(shift.expectedCash)}
                    hint={
                      shift.countedCash != null
                        ? `Contado ${money(shift.countedCash)}`
                        : "Sin arqueo de efectivo"
                    }
                  />
                  <SummaryCard
                    label="Virtual teórico"
                    value={money(shift.expectedDigital)}
                    hint={
                      shift.countedDigital != null
                        ? `Contado ${money(shift.countedDigital)}`
                        : "Sin arqueo virtual"
                    }
                  />
                  <SummaryCard
                    label="Total cobrado"
                    value={money(
                      shift.summary.paidTotal ??
                        shift.summary.cashSales + shift.summary.digitalSales,
                    )}
                    hint={`${shift.summary.salesCount} venta${shift.summary.salesCount === 1 ? "" : "s"} · ${shift.summary.movementCount} mov.`}
                  />
                </section>

                {(cashDiff != null || digitalDiff != null) && (
                  <section className="grid gap-2 sm:grid-cols-2">
                    {cashDiff != null && (
                      <DiffBadge
                        label="efectivo"
                        diff={cashDiff}
                        squareLabel="Efectivo cuadrado"
                      />
                    )}
                    {digitalDiff != null && (
                      <DiffBadge
                        label="virtual"
                        diff={digitalDiff}
                        squareLabel="Virtual cuadrado"
                      />
                    )}
                  </section>
                )}

                <section className="grid gap-2 sm:grid-cols-2">
                  <CloseStat
                    label="Ventas en efectivo"
                    value={money(shift.summary.cashSales)}
                  />
                  <CloseStat
                    label="Ventas virtuales"
                    value={money(shift.summary.digitalSales)}
                  />
                  <CloseStat
                    label="Ventas anuladas"
                    value={money(shift.summary.voidedSales)}
                  />
                  <CloseStat
                    label="Ventas completadas"
                    value={String(shift.summary.completedSalesCount ?? "—")}
                  />
                </section>

                {paymentsByMethod.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      Medios de cobro
                    </h3>
                    <MethodTable rows={paymentsByMethod} empty="Sin cobros." />
                  </section>
                )}

                {salesByBrand.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      Por marca
                    </h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {salesByBrand.map((brand) => {
                        const methods = paymentsByBrandMethod.filter(
                          (r) => r.brandId === brand.brandId,
                        );
                        return (
                          <div
                            key={brand.brandId}
                            className="rounded-xl border border-border bg-card px-3 py-2.5"
                          >
                            <div className="flex items-center gap-1.5">
                              <Store className="h-3.5 w-3.5 text-primary" />
                              <p className="truncate text-sm font-medium">
                                {brand.brandName}
                              </p>
                            </div>
                            <p className="mt-1 font-display text-lg font-semibold tabular-nums text-primary">
                              {money(brand.amount)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Cobrado {money(brand.paidAllocated)}
                              {methods.length > 0
                                ? ` · ${methods.map((m) => m.methodName).join(", ")}`
                                : ""}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {(shift.notes || shift.closingNotes) && (
                  <section className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      Notas
                    </h3>
                    <div className="space-y-2 rounded-xl border border-border bg-muted/20 px-3 py-2.5 text-sm">
                      {shift.notes && (
                        <p>
                          <span className="text-muted-foreground">Apertura: </span>
                          {shift.notes}
                        </p>
                      )}
                      {shift.closingNotes && (
                        <p>
                          <span className="text-muted-foreground">Cierre: </span>
                          {shift.closingNotes}
                        </p>
                      )}
                    </div>
                  </section>
                )}
              </div>
            )}

            {tab === "actividad" && (
              <div className="flex min-h-[28rem] flex-col overflow-hidden rounded-2xl border border-border bg-card">
                <div className="shrink-0 space-y-2 border-b border-border bg-muted/25 px-3 py-2.5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className="text-sm font-medium tracking-tight">
                        Actividad del turno
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        {filteredLedger.length} de {ledgerRows.length}{" "}
                        {ledgerRows.length === 1 ? "registro" : "registros"}
                      </p>
                    </div>
                    <div className="relative w-full sm:max-w-xs">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <input
                        className={cn(fieldClass, "h-9 pl-9")}
                        value={ledgerQuery}
                        onChange={(e) => setLedgerQuery(e.target.value)}
                        placeholder="Buscar nº, motivo, cliente…"
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                      {LEDGER_FILTERS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setLedgerFilter(f.id)}
                          className={cn(
                            "shrink-0 rounded-full px-3 py-1 text-xs font-medium transition",
                            ledgerFilter === f.id
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        className={cn(filterSelectClass, "min-w-[9.5rem]")}
                        value={ledgerMethodCode}
                        onChange={(e) => setLedgerMethodCode(e.target.value)}
                      >
                        <option value="">Todos los medios</option>
                        {methodFilterOptions.map((m) => (
                          <option key={m.code} value={m.code}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      <select
                        className={cn(filterSelectClass, "min-w-[9rem]")}
                        value={ledgerBrandId}
                        onChange={(e) => setLedgerBrandId(e.target.value)}
                      >
                        <option value="">Todas las marcas</option>
                        {salesByBrand.map((b) => (
                          <option key={b.brandId} value={b.brandId}>
                            {b.brandName}
                          </option>
                        ))}
                      </select>
                      {hasActiveLedgerFilters && (
                        <button
                          type="button"
                          className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                          onClick={() => {
                            setLedgerFilter("all");
                            setLedgerBrandId("");
                            setLedgerMethodCode("");
                            setLedgerQuery("");
                          }}
                        >
                          Limpiar
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead className="sticky top-0 z-10 bg-muted/95 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">Hora</th>
                        <th className="px-3 py-2.5 font-medium">Tipo</th>
                        <th className="px-3 py-2.5 font-medium">Detalle</th>
                        <th className="px-3 py-2.5 font-medium">Info</th>
                        <th className="px-3 py-2.5 text-right font-medium">Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedLedger.map((row) => (
                        <tr
                          key={row.id}
                          className="border-t border-border transition-colors hover:bg-muted/20"
                        >
                          <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-muted-foreground">
                            {formatTime(row.at)}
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
                          <td className="max-w-[16rem] truncate px-3 py-2.5 font-medium">
                            {row.detail}
                          </td>
                          <td className="max-w-[12rem] truncate px-3 py-2.5 text-xs text-muted-foreground">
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
                            {row.amount == null ? "—" : money(row.amount)}
                          </td>
                        </tr>
                      ))}
                      {filteredLedger.length === 0 && (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-4 py-14 text-center text-sm text-muted-foreground"
                          >
                            {ledgerRows.length === 0
                              ? "Sin actividad en este turno."
                              : "Ningún registro coincide con el filtro."}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <ListPagination
                  page={safeLedgerPage}
                  totalPages={ledgerTotalPages}
                  total={filteredLedger.length}
                  label={filteredLedger.length === 1 ? "registro" : "registros"}
                  onPageChange={setLedgerPage}
                  compact
                />
              </div>
            )}

            {tab === "arqueos" && (
              <div className="space-y-4">
                <section className="grid gap-2 sm:grid-cols-2">
                  <CloseStat
                    label="Efectivo contado"
                    value={
                      shift.countedCash != null ? money(shift.countedCash) : "—"
                    }
                  />
                  <CloseStat
                    label="Virtual contado"
                    value={
                      shift.countedDigital != null
                        ? money(shift.countedDigital)
                        : "—"
                    }
                  />
                  <CloseStat
                    label="Diff efectivo"
                    value={cashDiff != null ? money(cashDiff) : "—"}
                  />
                  <CloseStat
                    label="Diff virtual"
                    value={digitalDiff != null ? money(digitalDiff) : "—"}
                  />
                </section>

                <div className="overflow-hidden rounded-xl border border-border">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Tipo</th>
                        <th className="px-3 py-2 text-right font-medium">Teórico</th>
                        <th className="px-3 py-2 text-right font-medium">Contado</th>
                        <th className="px-3 py-2 text-right font-medium">Diff</th>
                        <th className="px-3 py-2 font-medium">Fecha</th>
                        <th className="px-3 py-2 font-medium">Notas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shift.counts.map((c) => (
                        <tr key={c.id} className="border-t border-border">
                          <td className="px-3 py-2.5 font-medium">
                            {c.kind === "CLOSING"
                              ? "Cierre"
                              : c.kind === "INTERIM"
                                ? "Intermedio"
                                : c.kind}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {money(c.expectedCash)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {money(c.countedCash)}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-2.5 text-right font-medium tabular-nums",
                              Math.abs(c.difference) > 0.001
                                ? c.difference > 0
                                  ? "text-emerald-700"
                                  : "text-destructive"
                                : "text-muted-foreground",
                            )}
                          >
                            {money(c.difference)}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-muted-foreground">
                            {formatDt(c.createdAt)}
                          </td>
                          <td className="max-w-[12rem] truncate px-3 py-2.5 text-xs text-muted-foreground">
                            {c.notes || "—"}
                          </td>
                        </tr>
                      ))}
                      {shift.counts.length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className="px-3 py-10 text-center text-sm text-muted-foreground"
                          >
                            Sin arqueos registrados en este turno.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function BreakdownDetail({
  view,
  cashMethods,
  digitalMethods,
  allMethods,
  brands,
  brandMethods,
  expectedCash,
  openingFloat,
}: {
  view: DetailView;
  cashMethods: CashPaymentMethodBreakdown[];
  digitalMethods: CashPaymentMethodBreakdown[];
  allMethods: CashPaymentMethodBreakdown[];
  brands: CashBrandBreakdown[];
  brandMethods: CashBrandMethodBreakdown[];
  expectedCash: number;
  openingFloat: number;
}) {
  if (view.type === "cash") {
    const total = cashMethods.reduce((s, m) => s + m.amount, 0);
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Cobros confirmados en efectivo. El efectivo teórico en cajón (
          {money(expectedCash)}) también incluye fondo inicial ({money(openingFloat)}) y
          movimientos manuales.
        </p>
        <MethodTable rows={cashMethods} empty="Sin cobros en efectivo." />
        <TotalRow label="Total efectivo cobrado" value={total} />
      </div>
    );
  }

  if (view.type === "digital") {
    const total = digitalMethods.reduce((s, m) => s + m.amount, 0);
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Sumá lo de cada app/cuenta y verificá que coincida con estos montos.
        </p>
        <MethodTable rows={digitalMethods} empty="Sin cobros virtuales." />
        <TotalRow label="Total ventas virtuales" value={total} />
      </div>
    );
  }

  if (view.type === "methods") {
    const total = allMethods.reduce((s, m) => s + m.amount, 0);
    return (
      <div className="space-y-4">
        <MethodTable rows={allMethods} empty="Sin cobros confirmados." />
        <TotalRow label="Total cobrado" value={total} />
      </div>
    );
  }

  if (view.type === "brands") {
    return (
      <div className="space-y-3">
        {brands.map((b) => (
          <div key={b.brandId} className="rounded-xl border border-border px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">{b.brandName}</p>
              <p className="font-display font-semibold tabular-nums">{money(b.amount)}</p>
            </div>
            <p className="text-xs text-muted-foreground">
              Cobrado {money(b.paidAllocated)} · {b.itemsCount} ítems
            </p>
          </div>
        ))}
        {brands.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Sin ventas por marca.
          </p>
        )}
      </div>
    );
  }

  const brand = brands.find((b) => b.brandId === view.brandId);
  const rows = brandMethods.filter((r) => r.brandId === view.brandId);
  return (
    <div className="space-y-4">
      {brand && (
        <div className="grid gap-2 sm:grid-cols-2">
          <CloseStat label="Ventas (ítems)" value={money(brand.amount)} />
          <CloseStat label="Cobrado asignado" value={money(brand.paidAllocated)} />
        </div>
      )}
      <div className="overflow-hidden rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Medio</th>
              <th className="px-3 py-2 text-left font-medium">Tipo</th>
              <th className="px-3 py-2 text-right font-medium">Monto</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.brandId}-${r.methodCode}`} className="border-t border-border">
                <td className="px-3 py-2 font-medium">{r.methodName}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground">
                  {r.isCash ? "Efectivo" : "Virtual"}
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                  {money(r.amount)}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">
                  Sin cobros asignados a esta marca.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MethodTable({
  rows,
  empty,
}: {
  rows: CashPaymentMethodBreakdown[];
  empty: string;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Medio</th>
            <th className="px-3 py-2 text-right font-medium">Cobros</th>
            <th className="px-3 py-2 text-right font-medium">Monto</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.code} className="border-t border-border">
              <td className="px-3 py-2.5 font-medium">{m.name}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                {m.paymentsCount}
              </td>
              <td className="px-3 py-2.5 text-right font-display text-base font-semibold tabular-nums">
                {money(m.amount)}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={3} className="px-3 py-8 text-center text-muted-foreground">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function DiffBadge({
  label,
  diff,
  squareLabel,
}: {
  label: string;
  diff: number;
  squareLabel: string;
}) {
  const square = Math.abs(diff) < 0.001;
  return (
    <div
      className={cn(
        "rounded-xl border px-3 py-2 text-sm",
        square
          ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-900"
          : diff > 0
            ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-900"
            : "border-destructive/30 bg-destructive/10 text-destructive",
      )}
    >
      <span className="font-medium">
        {square ? squareLabel : diff > 0 ? `Sobrante ${label}` : `Faltante ${label}`}
      </span>
      {!square && (
        <span className="ml-2 font-display font-semibold tabular-nums">
          {money(Math.abs(diff))}
        </span>
      )}
      <p className="mt-0.5 text-xs opacity-80">
        Diff = contado − teórico ({money(diff)}).
      </p>
    </div>
  );
}

function TotalRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 px-3 py-2.5">
      <span className="text-sm font-medium">{label}</span>
      <span className="font-display text-lg font-semibold tabular-nums">{money(value)}</span>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  hint,
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  onClick?: () => void;
}) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "rounded-xl border border-border bg-card px-3 py-2.5 text-left shadow-sm transition",
        onClick && "hover:border-primary/30 hover:shadow-md",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        {onClick ? (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : null}
      </div>
      <p className="mt-0.5 font-display text-lg font-semibold tabular-nums tracking-tight sm:text-xl">
        {value}
      </p>
      {hint ? (
        <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">{hint}</p>
      ) : null}
    </Comp>
  );
}

function CloseStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-muted/20 px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-0.5 font-display text-base font-semibold tabular-nums">
        {value}
      </p>
    </div>
  );
}

function ShiftSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
      <div className="grid shrink-0 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-3">
            <Skeleton className="mb-2 h-3 w-24" />
            <Skeleton className="h-7 w-28" />
          </div>
        ))}
      </div>
      <div className="min-h-0 flex-1 rounded-2xl border border-border bg-card p-4">
        <Skeleton className="mb-3 h-5 w-48" />
        <SkeletonLines rows={6} />
      </div>
    </div>
  );
}
