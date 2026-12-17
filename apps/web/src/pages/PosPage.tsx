import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ClipboardList,
  History,
  Minus,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Store,
  Trash2,
} from "lucide-react";
import {
  FULFILLMENT_STATUS_LABELS,
  FULFILLMENT_STATUS_TRANSITIONS,
  SALE_CHANNEL_LABELS,
  SALE_KIND_LABELS,
  SALE_PAYMENT_STATUS_LABELS,
  roundMoney,
} from "@cabana/shared";
import { CustomerSearchField } from "@/components/pos/CustomerSearchField";
import { Button } from "@/components/ui/button";
import { ListPagination } from "@/components/ui/list-pagination";
import { Modal } from "@/components/ui/modal";
import { Skeleton, SkeletonLines, SkeletonTableRows } from "@/components/ui/skeleton";
import { ApiClientError } from "@/services/api";
import { getBrands, getCategories } from "@/services/catalog";
import { getCustomers } from "@/services/customers";
import { openInventoryUnit } from "@/services/inventory";
import {
  addSalePayment,
  composeSaleWhatsapp,
  createPosSale,
  getOpenShift,
  getPaymentMethods,
  getPosCatalog,
  getPosSales,
  getSaleTicket,
  openCashShift,
  updateSaleDetails,
  updateSaleFulfillment,
  voidPosSale,
  voidSalePayment,
  type PosCatalogItem,
  type SaleDto,
} from "@/services/pos";
import { useAuthStore } from "@/stores/auth-store";
import { askText } from "@/stores/input-dialog-store";
import { toast } from "@/stores/toast-store";
import {
  formatMoneyTyping,
  formatQtyDisplay,
  formatQtyTyping,
  parseMoneyInput,
  parseQtyInput,
} from "@/lib/input-format";
import { buildTicketHtml, openTicketPrint, openWhatsappUrl } from "@/lib/ticket";
import { cn } from "@/lib/utils";

type CartExtra = {
  ingredientId: string;
  name: string;
  quantity: number;
  unitLabel: string;
  allowsDecimal: boolean;
  /** Precio cobrado por unidad base del ingrediente. */
  unitPrice: number;
};

type CartLine = {
  key: string;
  product: PosCatalogItem;
  quantity: number;
  unitPrice: number;
  itemType: "PRODUCT" | "SANDWICH_MADE_TO_ORDER";
  saleMode?: "UNIT" | "WEIGHT";
  sandwichRecipeId: string | null;
  sandwichMode: "MADE_TO_ORDER" | null;
  extras?: CartExtra[];
};

type CustomizeDraftExtra = {
  ingredientId: string;
  name: string;
  unitLabel: string;
  allowsDecimal: boolean;
  salePrice: number;
  qtyText: string;
  unitPriceText: string;
};

function extrasCharge(extras: CartExtra[]) {
  return roundMoney(extras.reduce((sum, e) => sum + e.quantity * e.unitPrice, 0));
}

function sandwichPriceWithExtras(product: PosCatalogItem, extras: CartExtra[]) {
  const base = product.sandwichRecipe?.finalPrice ?? product.salePrice;
  return roundMoney(base + extrasCharge(extras));
}

/** Firma estable de extras: mismas cantidades/precios = misma línea de carrito. */
function extrasFingerprint(extras: CartExtra[] | undefined): string {
  if (!extras?.length) return "";
  return [...extras]
    .map(
      (e) =>
        `${e.ingredientId}:${e.quantity.toFixed(4)}:${e.unitPrice.toFixed(2)}`,
    )
    .sort()
    .join("|");
}

function newCartLineKey(
  productId: string,
  itemType: CartLine["itemType"],
  saleMode: CartLine["saleMode"] | undefined,
  extras: CartExtra[] | undefined,
) {
  const mode = saleMode ?? "WEIGHT";
  const fp = extrasFingerprint(extras);
  return `${productId}:${itemType}:${mode}:${fp || "plain"}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
}

function findMergeableLine(
  lines: CartLine[],
  candidate: {
    productId: string;
    itemType: CartLine["itemType"];
    saleMode?: CartLine["saleMode"];
    unitPrice: number;
    extras?: CartExtra[];
  },
  exceptKey?: string,
) {
  const modeKey = candidate.saleMode ?? "WEIGHT";
  const fp = extrasFingerprint(candidate.extras);
  return lines.find(
    (l) =>
      l.key !== exceptKey &&
      l.product.id === candidate.productId &&
      l.itemType === candidate.itemType &&
      (l.saleMode ?? "WEIGHT") === modeKey &&
      extrasFingerprint(l.extras) === fp &&
      Math.abs(l.unitPrice - candidate.unitPrice) < 0.001,
  );
}

function draftExtrasCharge(extras: CustomizeDraftExtra[]) {
  return roundMoney(
    extras.reduce((sum, e) => {
      const qty = parseQtyInput(e.qtyText);
      if (!(qty > 0)) return sum;
      return sum + qty * parseMoneyInput(e.unitPriceText);
    }, 0),
  );
}

function draftExtrasAsCart(extras: CustomizeDraftExtra[]): CartExtra[] {
  return extras
    .map((e) => {
      const qty = parseQtyInput(e.qtyText);
      if (!(qty > 0)) return null;
      return {
        ingredientId: e.ingredientId,
        name: e.name,
        quantity: qty,
        unitLabel: e.unitLabel,
        allowsDecimal: e.allowsDecimal,
        unitPrice: parseMoneyInput(e.unitPriceText),
      } satisfies CartExtra;
    })
    .filter((e): e is CartExtra => e != null);
}

const DECIMAL_QTY_PRESETS = ["0,050", "0,100", "0,200", "0,500"] as const;
const INTEGER_QTY_PRESETS = ["1", "2", "3"] as const;

type FulfillmentKey = keyof typeof FULFILLMENT_STATUS_LABELS;
type PayDraft = {
  code: string;
  amount: string;
  tendered: string;
  confirmed: boolean;
  /** Solo CREDIT: % informativo (no cambia el total de la venta). */
  cardInterestPct: string;
};

function emptyPayDraft(code = "CASH", amount = ""): PayDraft {
  return { code, amount, tendered: "", confirmed: true, cardInterestPct: "" };
}

/** Nota persistida en el cobro: el sistema guarda `amount`, el resto es informativo para el cliente. */
function buildCreditFinanceNote(amount: number, pctRaw: string): string | null {
  const pct = parseQtyInput(pctRaw);
  if (!(amount > 0) || !(pct > 0)) return null;
  const customerTotal = roundMoney(amount * (1 + pct / 100));
  const interest = roundMoney(customerTotal - amount);
  const pctLabel = Number.isInteger(pct)
    ? String(pct)
    : pct.toLocaleString("es-AR", { maximumFractionDigits: 2 });
  return `Tarjeta info: +${pctLabel}% ($${interest.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}) · al cliente $${customerTotal.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function creditCustomerTotal(amount: number, pctRaw: string): number | null {
  const pct = parseQtyInput(pctRaw);
  if (!(amount > 0) || !(pct > 0)) return null;
  return roundMoney(amount * (1 + pct / 100));
}
type Panel = "cart" | "orders" | "history";

const fieldClass =
  "w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

const fieldCompactClass =
  "w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/25";

function money(n: number) {
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS" });
}

/** Valor monetario para inputs (es-AR, sin símbolo). */
function moneyInputValue(n: number) {
  if (!Number.isFinite(n) || n <= 0) return "";
  return n.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function lineAllowsStep(line: CartLine) {
  return line.saleMode === "UNIT" || !line.product.baseUnit.allowsDecimal;
}

function stockLabel(product: PosCatalogItem) {
  if (product.isSandwich) return `${product.availablePortions ?? product.stock} disp.`;
  if (product.dualMode) {
    return `${product.intactUnits} u · ${product.openedStock} ${product.baseUnit.symbol}`;
  }
  return `${product.stock} ${product.baseUnit.symbol}`;
}

/** Coincide exacto por código de barras o SKU (flujo de escáner). */
function findExactScanMatch(rows: PosCatalogItem[], code: string) {
  const q = code.trim().toLowerCase();
  if (!q) return null;
  const byBarcode = rows.find((p) => (p.barcode ?? "").trim().toLowerCase() === q);
  if (byBarcode) return byBarcode;
  const bySku = rows.find((p) => (p.sku ?? "").trim().toLowerCase() === q);
  if (bySku) return bySku;
  return null;
}

function looksLikeBarcode(code: string) {
  return /^[0-9]{6,}$/.test(code.trim());
}

function roundQty4(n: number) {
  return Number(n.toFixed(4));
}

/** Kg por peso ya reservados en el carrito (no descontados aún del stock abierto). */
function cartWeightReserved(cart: CartLine[], productId: string) {
  return roundQty4(
    cart
      .filter((l) => l.product.id === productId && l.saleMode === "WEIGHT")
      .reduce((sum, l) => sum + l.quantity, 0),
  );
}

type DualWeightOpenPlan =
  | { status: "ok" }
  | {
      status: "need_open";
      units: number;
      shortfall: number;
      available: number;
      openedAfter: number;
      unitWeight: number;
    }
  | {
      status: "insufficient";
      units: number;
      shortfall: number;
      available: number;
      unitWeight: number;
    };

/**
 * Si el peso a agregar supera el stock abierto disponible (descontando el carrito),
 * calcula cuántas cuartas hay que abrir.
 */
function dualWeightOpenPlan(
  product: PosCatalogItem,
  qtyToAdd: number,
  cart: CartLine[],
): DualWeightOpenPlan {
  if (!product.dualMode || !(qtyToAdd > 0)) return { status: "ok" };
  const unitWeight = product.unitWeight ?? 0;
  if (!(unitWeight > 0)) return { status: "ok" };

  const reserved = cartWeightReserved(cart, product.id);
  const available = roundQty4(Math.max(0, product.openedStock - reserved));
  if (qtyToAdd <= available + 1e-9) return { status: "ok" };

  const shortfall = roundQty4(qtyToAdd - available);
  const units = Math.max(1, Math.ceil(shortfall / unitWeight - 1e-12));
  const openedAfter = roundQty4(available + units * unitWeight);
  if (product.intactUnits < units) {
    return { status: "insufficient", units, shortfall, available, unitWeight };
  }
  return { status: "need_open", units, shortfall, available, openedAfter, unitWeight };
}

type OpenUnitPrompt = {
  product: PosCatalogItem;
  quantity: number;
  units: number;
  shortfall: number;
  available: number;
  openedAfter: number;
  unitWeight: number;
};

type AddProductOpts = Partial<CartLine> & { skipOpenCheck?: boolean };

const ORDERS_PAGE_SIZE = 12;
const HISTORY_PAGE_SIZE = 15;

export function PosPage() {
  const queryClient = useQueryClient();
  const canSell = useAuthStore((s) => s.hasPermission("pos:create"));
  const canVoid = useAuthStore((s) => s.hasPermission("pos:void"));
  const canDiscount = useAuthStore((s) => s.hasPermission("pos:discount"));
  const canOpenUnit = useAuthStore((s) => s.hasPermission("inventory:create"));
  const searchRef = useRef<HTMLInputElement>(null);
  /** Código pendiente de Enter del escáner mientras llega el catálogo. */
  const pendingScanRef = useRef<string | null>(null);

  const [query, setQuery] = useState("");
  const [brandId, setBrandId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [weightProduct, setWeightProduct] = useState<PosCatalogItem | null>(null);
  const [weightQty, setWeightQty] = useState("");
  const [dualPick, setDualPick] = useState<PosCatalogItem | null>(null);
  const [openUnitPrompt, setOpenUnitPrompt] = useState<OpenUnitPrompt | null>(null);
  const [customizeTarget, setCustomizeTarget] = useState<{
    product: PosCatalogItem;
    lineKey?: string;
    quantity: number;
  } | null>(null);
  const [customizeExtras, setCustomizeExtras] = useState<CustomizeDraftExtra[]>([]);
  const [focusExtraId, setFocusExtraId] = useState<string | null>(null);
  const [otherExtrasOpen, setOtherExtrasOpen] = useState(false);
  const [otherExtrasQuery, setOtherExtrasQuery] = useState("");
  const extraQtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [adjustmentMode, setAdjustmentMode] = useState<"discount" | "interest">("discount");
  const [adjustmentAmount, setAdjustmentAmount] = useState("");
  const [payments, setPayments] = useState<PayDraft[]>([emptyPayDraft()]);
  const [openingFloat, setOpeningFloat] = useState(moneyInputValue(1000));
  const [searchParams, setSearchParams] = useSearchParams();
  const pendingAddIdRef = useRef<string | null>(null);
  const addFromHomeConsumedRef = useRef(false);
  const [panel, setPanel] = useState<Panel>(
    searchParams.get("tab") === "orders" ? "orders" : "cart",
  );
  const [ordersPage, setOrdersPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [saleKind, setSaleKind] = useState<"COUNTER" | "ORDER">("COUNTER");
  const [channel, setChannel] = useState<"PICKUP" | "DELIVERY">("PICKUP");
  const [payModal, setPayModal] = useState<{
    sale: SaleDto;
    rows: PayDraft[];
  } | null>(null);
  const [editModal, setEditModal] = useState<{
    sale: SaleDto;
    customerName: string;
    phone: string;
    channel: "PICKUP" | "DELIVERY";
    address: string;
    notes: string;
  } | null>(null);
  const [lastSale, setLastSale] = useState<SaleDto | null>(null);
  const [allowReprint, setAllowReprint] = useState(true);
  const [detailSaleId, setDetailSaleId] = useState<string | null>(null);
  const lastMutationErrorRef = useRef<string | null>(null);

  const brandsQuery = useQuery({ queryKey: ["brands"], queryFn: getBrands });
  const categoriesQuery = useQuery({
    queryKey: ["categories", brandId],
    queryFn: () => getCategories(brandId || undefined),
  });
  const shiftQuery = useQuery({
    queryKey: ["pos-shift"],
    queryFn: getOpenShift,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  const methodsQuery = useQuery({
    queryKey: ["pos-payment-methods"],
    queryFn: getPaymentMethods,
    staleTime: 60_000,
  });
  const searchTerm = query.trim();
  // Sin búsqueda: opciones rápidas = sándwiches. Con búsqueda: resultados del catálogo.
  const showQuickSandwiches = searchTerm.length === 0;
  const extrasCatalogQuery = useQuery({
    queryKey: ["pos-catalog", "extras-picker"],
    queryFn: () => getPosCatalog({}),
    enabled: Boolean(customizeTarget),
    staleTime: 60_000,
  });
  const catalogQuery = useQuery({
    queryKey: ["pos-catalog", searchTerm, brandId, categoryId, showQuickSandwiches],
    queryFn: () =>
      getPosCatalog({
        q: searchTerm || undefined,
        brandId: brandId || undefined,
        categoryId: categoryId || undefined,
        sandwichesOnly: showQuickSandwiches,
      }),
    placeholderData: (prev) => prev,
  });
  const shift = shiftQuery.data?.data ?? null;
  const shiftId = shift?.id ?? null;

  const historyQuery = useQuery({
    queryKey: ["pos-sales", "history", shiftId, historyPage],
    queryFn: () =>
      getPosSales({
        status: "COMPLETED,VOIDED",
        cashShiftId: shiftId!,
        page: historyPage,
        limit: HISTORY_PAGE_SIZE,
      }),
    enabled: panel === "history" && Boolean(shiftId),
    placeholderData: (prev) => prev,
  });
  const ordersQuery = useQuery({
    queryKey: ["pos-sales", "orders", shiftId, ordersPage],
    queryFn: () =>
      getPosSales({
        saleKind: "ORDER",
        status: "OPEN",
        cashShiftId: shiftId!,
        page: ordersPage,
        limit: ORDERS_PAGE_SIZE,
      }),
    enabled: Boolean(shiftId),
    placeholderData: (prev) => prev,
  });
  const customersQuery = useQuery({
    queryKey: ["customers-pos"],
    queryFn: () => getCustomers({}),
  });
  const methods = methodsQuery.data?.data ?? [];
  const catalog = catalogQuery.data?.data ?? [];
  const customers = customersQuery.data?.data ?? [];
  const openOrders = useMemo(() => ordersQuery.data?.data ?? [], [ordersQuery.data?.data]);
  const historySales = useMemo(() => historyQuery.data?.data ?? [], [historyQuery.data?.data]);
  const ordersMeta = ordersQuery.data?.meta;
  const historyMeta = historyQuery.data?.meta;
  const ordersTotal = ordersMeta?.total ?? openOrders.length;
  const historyTotal = historyMeta?.total ?? historySales.length;
  const ordersTotalPages = ordersMeta?.totalPages ?? 1;
  const historyTotalPages = historyMeta?.totalPages ?? 1;
  const detailSale = useMemo(() => {
    if (!detailSaleId) return null;
    return (
      openOrders.find((s) => s.id === detailSaleId) ??
      historySales.find((s) => s.id === detailSaleId) ??
      (lastSale?.id === detailSaleId ? lastSale : null)
    );
  }, [detailSaleId, openOrders, historySales, lastSale]);
  const cartCount = cart.reduce((n, line) => n + (lineAllowsStep(line) ? line.quantity : 1), 0);

  const subtotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0),
    [cart],
  );
  const adjustmentValue = canDiscount ? Math.max(0, parseMoneyInput(adjustmentAmount)) : 0;
  const discount = adjustmentMode === "discount" ? adjustmentValue : 0;
  const surcharge = adjustmentMode === "interest" ? adjustmentValue : 0;
  const total = Math.max(0, Number((subtotal - discount + surcharge).toFixed(2)));

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  useEffect(() => {
    if (searchParams.get("tab") === "orders") setPanel("orders");
  }, [searchParams]);

  useEffect(() => {
    const qParam = searchParams.get("q");
    const addId = searchParams.get("add");
    if (!qParam && !addId) return;

    if (qParam) {
      setQuery(qParam);
      setBrandId("");
      setCategoryId("");
      setPanel("cart");
    }
    if (addId) {
      pendingAddIdRef.current = addId;
      addFromHomeConsumedRef.current = false;
      setPanel("cart");
    }

    const next = new URLSearchParams(searchParams);
    next.delete("q");
    next.delete("add");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    setDetailSaleId(null);
  }, [panel]);

  useEffect(() => {
    setOrdersPage(1);
    setHistoryPage(1);
  }, [shiftId]);

  useEffect(() => {
    if (ordersPage > ordersTotalPages) setOrdersPage(ordersTotalPages);
  }, [ordersPage, ordersTotalPages]);

  useEffect(() => {
    if (historyPage > historyTotalPages) setHistoryPage(historyTotalPages);
  }, [historyPage, historyTotalPages]);

  useEffect(() => {
    if (showQuickSandwiches) {
      setBrandId("");
      setCategoryId("");
    }
  }, [showQuickSandwiches]);

  useEffect(() => {
    if (saleKind === "COUNTER" && payments.length === 1 && payments[0]) {
      setPayments([{ ...payments[0], amount: moneyInputValue(total) }]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, saleKind]);

  function changeSaleKind(kind: "COUNTER" | "ORDER") {
    setSaleKind(kind);
    if (kind === "ORDER") {
      setPayments((prev) => prev.map((p) => ({ ...p, amount: "", tendered: "" })));
    }
  }

  function openCustomizeSandwich(product: PosCatalogItem, line?: CartLine) {
    if (!product.isSandwich || !product.sandwichRecipe) return;
    const existing = line?.extras ?? [];
    const drafts: CustomizeDraftExtra[] = existing.map((e) => ({
      ingredientId: e.ingredientId,
      name: e.name,
      unitLabel: e.unitLabel,
      allowsDecimal: e.allowsDecimal,
      salePrice: e.unitPrice,
      qtyText: formatQtyDisplay(e.quantity, e.allowsDecimal, e.allowsDecimal ? 3 : 0),
      unitPriceText: e.unitPrice.toLocaleString("es-AR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    }));
    setCustomizeTarget({
      product,
      lineKey: line?.key,
      quantity: line?.quantity ?? 1,
    });
    setCustomizeExtras(drafts);
    setFocusExtraId(null);
    setOtherExtrasOpen(false);
    setOtherExtrasQuery("");
  }

  function closeCustomize() {
    setCustomizeTarget(null);
    setCustomizeExtras([]);
    setFocusExtraId(null);
    setOtherExtrasOpen(false);
    setOtherExtrasQuery("");
  }

  function addCustomizeIngredient(ingredient: {
    ingredientId: string;
    name: string;
    salePrice: number;
    unitLabel: string;
    allowsDecimal: boolean;
  }) {
    setCustomizeExtras((prev) => {
      if (prev.some((e) => e.ingredientId === ingredient.ingredientId)) return prev;
      return [
        ...prev,
        {
          ingredientId: ingredient.ingredientId,
          name: ingredient.name,
          unitLabel: ingredient.unitLabel,
          allowsDecimal: ingredient.allowsDecimal,
          salePrice: ingredient.salePrice,
          qtyText: "",
          unitPriceText: ingredient.salePrice.toLocaleString("es-AR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }),
        },
      ];
    });
    setFocusExtraId(ingredient.ingredientId);
    setOtherExtrasOpen(false);
    setOtherExtrasQuery("");
  }

  function setExtraQty(ingredientId: string, qtyText: string) {
    setCustomizeExtras((prev) =>
      prev.map((row) => (row.ingredientId === ingredientId ? { ...row, qtyText } : row)),
    );
  }

  useEffect(() => {
    if (!focusExtraId) return;
    const id = focusExtraId;
    let cancelled = false;
    let attempts = 0;

    const tryFocus = () => {
      if (cancelled) return;
      const el = extraQtyRefs.current[id];
      if (el) {
        el.focus({ preventScroll: true });
        el.select();
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        setFocusExtraId(null);
        return;
      }
      attempts += 1;
      if (attempts < 24) {
        window.requestAnimationFrame(tryFocus);
      } else {
        setFocusExtraId(null);
      }
    };

    const t = window.setTimeout(tryFocus, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [focusExtraId]);

  function applyCustomize() {
    if (!customizeTarget) return;
    const extras: CartExtra[] = [];
    for (const draft of customizeExtras) {
      const qty = parseQtyInput(draft.qtyText);
      if (!(qty > 0)) continue;
      const unitPrice = parseMoneyInput(draft.unitPriceText);
      if (!(unitPrice >= 0)) continue;
      extras.push({
        ingredientId: draft.ingredientId,
        name: draft.name,
        quantity: qty,
        unitLabel: draft.unitLabel,
        allowsDecimal: draft.allowsDecimal,
        unitPrice,
      });
    }
    const nextExtras = extras.length ? extras : undefined;
    const unitPrice = sandwichPriceWithExtras(customizeTarget.product, extras);
    const product = customizeTarget.product;
    const lineKey = customizeTarget.lineKey;
    const newFp = extrasFingerprint(nextExtras);

    if (!lineKey) {
      addProduct(product, {
        quantity: 1,
        unitPrice,
        extras: nextExtras,
        itemType: "SANDWICH_MADE_TO_ORDER",
        sandwichMode: "MADE_TO_ORDER",
      });
      closeCustomize();
      toast.success(
        extras.length
          ? `Sándwich personalizado: ${money(unitPrice)}`
          : "Sándwich sin extras.",
      );
      return;
    }

    setCart((prev) => {
      const source = prev.find((l) => l.key === lineKey);
      if (!source) return prev;

      const oldFp = extrasFingerprint(source.extras);
      const configChanged = oldFp !== newFp || Math.abs(source.unitPrice - unitPrice) >= 0.001;

      // Varias unidades iguales: solo 1 queda con la nueva config; el resto se mantiene.
      const shouldSplit = source.quantity > 1.0001 && configChanged;

      let next = prev;
      if (shouldSplit) {
        next = prev
          .map((l) =>
            l.key === lineKey
              ? { ...l, quantity: Number((l.quantity - 1).toFixed(4)) }
              : l,
          )
          .filter((l) => l.quantity > 0.0001);

        const mergeInto = findMergeableLine(
          next,
          {
            productId: product.id,
            itemType: "SANDWICH_MADE_TO_ORDER",
            saleMode: source.saleMode,
            unitPrice,
            extras: nextExtras,
          },
          lineKey,
        );
        if (mergeInto) {
          return next.map((l) =>
            l.key === mergeInto.key
              ? { ...l, quantity: Number((l.quantity + 1).toFixed(4)) }
              : l,
          );
        }
        return [
          ...next,
          {
            key: newCartLineKey(
              product.id,
              "SANDWICH_MADE_TO_ORDER",
              source.saleMode,
              nextExtras,
            ),
            product,
            quantity: 1,
            unitPrice,
            itemType: "SANDWICH_MADE_TO_ORDER" as const,
            saleMode: source.saleMode,
            sandwichRecipeId: product.sandwichRecipe?.id ?? null,
            sandwichMode: "MADE_TO_ORDER" as const,
            extras: nextExtras,
          },
        ];
      }

      // Una sola unidad (o misma config): actualizar in-place y fusionar si ya hay otra igual.
      next = prev.map((l) =>
        l.key === lineKey
          ? { ...l, extras: nextExtras, unitPrice }
          : l,
      );
      const updated = next.find((l) => l.key === lineKey);
      if (!updated) return next;
      const mergeInto = findMergeableLine(
        next,
        {
          productId: updated.product.id,
          itemType: updated.itemType,
          saleMode: updated.saleMode,
          unitPrice: updated.unitPrice,
          extras: updated.extras,
        },
        lineKey,
      );
      if (!mergeInto) return next;
      return next
        .filter((l) => l.key !== lineKey)
        .map((l) =>
          l.key === mergeInto.key
            ? {
                ...l,
                quantity: Number((l.quantity + updated.quantity).toFixed(4)),
              }
            : l,
        );
    });

    closeCustomize();
    toast.success(
      extras.length
        ? `1 sándwich personalizado: ${money(unitPrice)}`
        : "Sándwich sin extras.",
    );
  }

  function addProduct(product: PosCatalogItem, opts?: AddProductOpts) {
    if (product.dualMode && !opts?.saleMode) {
      setDualPick(product);
      return;
    }
    if (
      (product.dualMode && opts?.saleMode === "WEIGHT" && opts?.quantity === undefined) ||
      (!product.dualMode && product.baseUnit.allowsDecimal && opts?.quantity === undefined)
    ) {
      setWeightProduct(product);
      setWeightQty("");
      return;
    }

    const saleMode = opts?.saleMode;
    const dualUnit = product.dualMode && saleMode === "UNIT";
    const quantity = opts?.quantity ?? 1;

    if (
      product.dualMode &&
      saleMode === "WEIGHT" &&
      !opts?.skipOpenCheck &&
      quantity > 0
    ) {
      const plan = dualWeightOpenPlan(product, quantity, cart);
      if (plan.status === "need_open") {
        if (!canOpenUnit) {
          toast.error(
            `Hay ${formatQtyDisplay(plan.available, true, 3)} ${product.baseUnit.symbol} abiertos y faltan ${formatQtyDisplay(plan.shortfall, true, 3)}. Pedí abrir ${plan.units} cuarta${plan.units === 1 ? "" : "s"} o abrila desde Stock.`,
          );
          return;
        }
        setWeightProduct(null);
        setWeightQty("");
        setOpenUnitPrompt({
          product,
          quantity,
          units: plan.units,
          shortfall: plan.shortfall,
          available: plan.available,
          openedAfter: plan.openedAfter,
          unitWeight: plan.unitWeight,
        });
        return;
      }
      if (plan.status === "insufficient") {
        toast.error(
          `Stock insuficiente: abiertos ${formatQtyDisplay(plan.available, true, 3)} ${product.baseUnit.symbol} y ${product.intactUnits} cuarta${product.intactUnits === 1 ? "" : "s"}. Para ${formatQtyDisplay(quantity, true, 3)} ${product.baseUnit.symbol} hacen falta ${plan.units} cuarta${plan.units === 1 ? "" : "s"}.`,
        );
        return;
      }
    }
    const extras = opts?.extras ?? [];
    const nextExtras = extras.length ? extras : undefined;
    const itemType =
      opts?.itemType ?? (product.isSandwich ? "SANDWICH_MADE_TO_ORDER" : "PRODUCT");
    const unitPrice =
      opts?.unitPrice ??
      (product.isSandwich
        ? sandwichPriceWithExtras(product, extras)
        : dualUnit
          ? product.unitSalePrice ??
            Number(((product.salePrice || 0) * (product.unitWeight || 0)).toFixed(2))
          : product.salePrice);

    setCart((prev) => {
      const canMerge =
        itemType === "SANDWICH_MADE_TO_ORDER" ||
        (itemType === "PRODUCT" && (dualUnit || !product.baseUnit.allowsDecimal));
      const existing = canMerge
        ? findMergeableLine(prev, {
            productId: product.id,
            itemType,
            saleMode,
            unitPrice,
            extras: nextExtras,
          })
        : undefined;
      if (existing) {
        return prev.map((l) =>
          l.key === existing.key
            ? { ...l, quantity: Number((l.quantity + quantity).toFixed(4)) }
            : l,
        );
      }
      return [
        ...prev,
        {
          key: newCartLineKey(product.id, itemType, saleMode, nextExtras),
          product,
          quantity,
          unitPrice,
          itemType,
          saleMode,
          sandwichRecipeId: product.sandwichRecipe?.id ?? null,
          sandwichMode: opts?.sandwichMode ?? (product.isSandwich ? "MADE_TO_ORDER" : null),
          extras: nextExtras,
        },
      ];
    });
  }

  function focusSearchInput() {
    window.setTimeout(() => {
      searchRef.current?.focus();
      searchRef.current?.select?.();
    }, 0);
  }

  /** Agrega desde escaneo/búsqueda rápida, limpia el buscador y deja el foco listo. */
  function finishScanAdd(product: PosCatalogItem) {
    pendingScanRef.current = null;
    addProduct(product);
    setQuery("");
    setBrandId("");
    setCategoryId("");
    focusSearchInput();
  }

  function resolveScanCode(code: string, rows: PosCatalogItem[]): PosCatalogItem | null {
    const exact = findExactScanMatch(rows, code);
    if (exact) return exact;
    if (rows.length === 1) return rows[0] ?? null;
    return null;
  }

  function handleSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const code = query.trim();
    if (!code) return;

    const rowsReady =
      searchTerm === code &&
      !catalogQuery.isFetching &&
      !catalogQuery.isPlaceholderData &&
      Boolean(catalogQuery.data);

    if (rowsReady) {
      const match = resolveScanCode(code, catalog);
      if (match) {
        finishScanAdd(match);
        return;
      }
      if (looksLikeBarcode(code)) {
        toast.error(`No se encontró el código “${code}”.`);
        setQuery("");
        pendingScanRef.current = null;
        focusSearchInput();
        return;
      }
      if (catalog[0]) {
        finishScanAdd(catalog[0]);
        return;
      }
      toast.error("Sin resultados para agregar.");
      return;
    }

    // Escáner: Enter llega antes que la respuesta del catálogo.
    pendingScanRef.current = code;
  }

  useEffect(() => {
    const code = pendingScanRef.current;
    if (!code) return;
    if (catalogQuery.isFetching || catalogQuery.isPending) return;
    if (searchTerm !== code) return;
    if (catalogQuery.isPlaceholderData && !catalogQuery.data) return;

    const rows = catalogQuery.data?.data ?? [];
    const match = resolveScanCode(code, rows);
    if (match) {
      finishScanAdd(match);
      return;
    }
    pendingScanRef.current = null;
    if (looksLikeBarcode(code) || rows.length === 0) {
      toast.error(`No se encontró el código “${code}”.`);
      setQuery("");
      focusSearchInput();
    }
    // finishScanAdd / addProduct: resolución puntual de escaneo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    catalogQuery.data,
    catalogQuery.isFetching,
    catalogQuery.isPending,
    catalogQuery.isPlaceholderData,
    searchTerm,
  ]);

  useEffect(() => {
    const id = pendingAddIdRef.current;
    if (!id || addFromHomeConsumedRef.current || !shift) return;
    if (catalogQuery.isPending) return;

    const rows = catalogQuery.data?.data ?? [];
    const found = rows.find((p) => p.id === id);
    if (!found) {
      if (!catalogQuery.isFetching && searchTerm.length > 0) {
        addFromHomeConsumedRef.current = true;
        pendingAddIdRef.current = null;
        toast.error("No se encontró el producto para agregar a la venta.");
      }
      return;
    }

    addFromHomeConsumedRef.current = true;
    pendingAddIdRef.current = null;
    addProduct(found);
    setQuery("");
    setBrandId("");
    setCategoryId("");
    setMobileCartOpen(true);
    focusSearchInput();
    // addProduct es estable en la práctica para este deep-link de una sola vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shift, catalogQuery.data, catalogQuery.isPending, catalogQuery.isFetching, searchTerm]);

  function updateLineQty(key: string, quantity: number) {
    if (quantity <= 0.0001) {
      setCart((prev) => prev.filter((l) => l.key !== key));
      return;
    }
    setCart((prev) =>
      prev.map((l) =>
        l.key === key ? { ...l, quantity: Number(quantity.toFixed(4)) } : l,
      ),
    );
  }

  const openShiftMutation = useMutation({
    mutationFn: () => openCashShift({ openingFloat: parseMoneyInput(openingFloat) }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pos-shift"] }),
        queryClient.invalidateQueries({ queryKey: ["cash-shift"] }),
      ]);
      toast.success("Turno de caja abierto.");
    },
  });

  const openUnitForSaleMutation = useMutation({
    mutationFn: (input: { productId: string; units: number }) =>
      openInventoryUnit({ productId: input.productId, units: input.units }),
  });

  async function confirmOpenUnitForSale() {
    if (!openUnitPrompt || openUnitForSaleMutation.isPending) return;
    const prompt = openUnitPrompt;
    try {
      const res = await openUnitForSaleMutation.mutateAsync({
        productId: prompt.product.id,
        units: prompt.units,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pos-catalog"] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-balances"] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-movements"] }),
      ]);
      const balance = (
        res as {
          data?: {
            balance?: {
              quantity: number;
              intactUnits: number;
              totalKg: number;
            };
          };
        }
      ).data?.balance;
      const updatedProduct: PosCatalogItem = {
        ...prompt.product,
        openedStock: balance?.quantity ?? prompt.product.openedStock,
        intactUnits: balance?.intactUnits ?? prompt.product.intactUnits,
        stock: balance?.totalKg ?? prompt.product.stock,
      };
      setOpenUnitPrompt(null);
      addProduct(updatedProduct, {
        quantity: prompt.quantity,
        itemType: "PRODUCT",
        saleMode: "WEIGHT",
        skipOpenCheck: true,
      });
      focusSearchInput();
      toast.success(
        prompt.units === 1
          ? "Cuarta abierta. Producto agregado al carrito."
          : `${prompt.units} cuartas abiertas. Producto agregado al carrito.`,
      );
    } catch (error) {
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : "No se pudo abrir la cuarta.",
      );
    }
  }

  const saleMutation = useMutation({
    mutationFn: createPosSale,
    onSuccess: async (res) => {
      setLastSale(res.data);
      setCart([]);
      setCustomerId("");
      setCustomerName("");
      setAdjustmentMode("discount");
      setAdjustmentAmount("");
      setSaleKind("COUNTER");
      setChannel("PICKUP");
      setPayments([emptyPayDraft()]);
      setMobileCartOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pos-catalog"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-sales"] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-balances"] }),
        queryClient.invalidateQueries({ queryKey: ["customers"] }),
        queryClient.invalidateQueries({ queryKey: ["customers-pos"] }),
        queryClient.invalidateQueries({ queryKey: ["cash-shift"] }),
      ]);
      const ticket = await getSaleTicket(res.data.id);
      const t = ticket.data;
      const html = buildTicketHtml(t);
      setAllowReprint(t.allowTicketReprint !== false);
      const isOrder = res.data.saleKind === "ORDER";
      const balance = res.data.balanceDue ?? 0;
      const kindLabel = isOrder ? "Pedido" : "Venta";
      const paymentNote =
        isOrder && balance > 0.001
          ? res.data.paymentStatus === "PARTIAL"
            ? ` Cobro parcial · saldo ${money(balance)}.`
            : ` Sin cobrar · saldo ${money(balance)}.`
          : "";
      toast.success(`${kindLabel} ${res.data.number} registrado.${paymentNote}`, {
        actions: [
          { label: "Imprimir", onClick: () => openTicketPrint(html) },
          ...(t.showWhatsapp !== false
            ? [
                {
                  label: "WhatsApp",
                  onClick: () => whatsappMutation.mutate(res.data.id),
                },
              ]
            : []),
          ...(isOrder && balance > 0.001
            ? [
                {
                  label: "Cobrar",
                  onClick: () => openPayModal(res.data),
                },
              ]
            : []),
        ],
      });
    },
  });

  const whatsappMutation = useMutation({
    mutationFn: async (saleId: string) => {
      let phone: string | undefined;
      const composed = await composeSaleWhatsapp(saleId);
      if (composed.data.missingPhone || !composed.data.waUrl) {
        const entered = await askText({
          title: "Teléfono de WhatsApp",
          description: "La venta no tiene teléfono cargado. Ingresalo para armar el mensaje.",
          label: "Teléfono del cliente",
          placeholder: "Ej. 3815550000",
          required: true,
          minLength: 6,
          maxLength: 40,
          confirmLabel: "Continuar",
        });
        if (!entered) throw new Error("Cancelado");
        phone = entered;
        return composeSaleWhatsapp(saleId, { phone });
      }
      return composed;
    },
    onSuccess: (res) => {
      if (res.data.waUrl) {
        openWhatsappUrl(res.data.waUrl);
        toast.success("WhatsApp listo para enviar.");
      } else {
        toast.error("No se pudo armar el enlace de WhatsApp.");
      }
    },
  });

  const voidMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => voidPosSale(id, { reason }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["pos-sales"] });
      await queryClient.invalidateQueries({ queryKey: ["pos-catalog"] });
      toast.success("Venta anulada.");
    },
  });

  async function refreshSales() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["pos-sales"] }),
      queryClient.invalidateQueries({ queryKey: ["pos-catalog"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory-balances"] }),
      queryClient.invalidateQueries({ queryKey: ["customers"] }),
      queryClient.invalidateQueries({ queryKey: ["customers-pos"] }),
      queryClient.invalidateQueries({ queryKey: ["cash-shift"] }),
      queryClient.invalidateQueries({ queryKey: ["pos-shift"] }),
    ]);
  }

  const fulfillmentMutation = useMutation({
    mutationFn: ({ id, status, note }: { id: string; status: FulfillmentKey; note?: string }) =>
      updateSaleFulfillment(id, { status, note: note ?? null }),
    onSuccess: async (res) => {
      await refreshSales();
      toast.success(
        `Pedido ${res.data.number}: ${
          res.data.fulfillmentStatus
            ? FULFILLMENT_STATUS_LABELS[res.data.fulfillmentStatus]
            : "actualizado"
        }.`,
      );
    },
  });

  const payMutation = useMutation({
    mutationFn: async ({
      id,
      drafts,
    }: {
      id: string;
      drafts: Array<{
        code: string;
        amount: number;
        tendered?: number;
        confirmed: boolean;
        notes?: string | null;
      }>;
    }) => {
      let last: Awaited<ReturnType<typeof addSalePayment>> | null = null;
      try {
        for (const draft of drafts) {
          last = await addSalePayment(id, {
            paymentMethodCode: draft.code,
            amount: draft.amount,
            tenderedAmount: draft.tendered,
            confirmed: draft.confirmed,
            notes: draft.notes ?? null,
          });
        }
      } catch (error) {
        // Si falló a mitad de varios medios, los cobros previos ya quedaron guardados.
        await refreshSales();
        throw error;
      }
      if (!last) throw new Error("Sin cobros para registrar");
      return last;
    },
    onSuccess: async (res) => {
      setPayModal(null);
      await refreshSales();
      const balance = res.data.balanceDue ?? 0;
      toast.success(
        balance > 0.001
          ? `Cobro parcial en ${res.data.number}. Saldo ${money(balance)}`
          : `Cobro registrado en ${res.data.number}.`,
      );
    },
  });

  const voidPaymentMutation = useMutation({
    mutationFn: ({
      saleId,
      paymentId,
      reason,
    }: {
      saleId: string;
      paymentId: string;
      reason?: string;
    }) => voidSalePayment(saleId, paymentId, reason ? { reason } : {}),
    onSuccess: async (res) => {
      await refreshSales();
      const balance = res.data.balanceDue ?? 0;
      const first = methods.find((m) => m.code === "CASH") ?? methods[0];
      setPayModal((prev) =>
        prev && prev.sale.id === res.data.id
          ? {
              sale: res.data,
              rows: [emptyPayDraft(first?.code ?? "CASH", moneyInputValue(balance))],
            }
          : prev,
      );
      toast.success(
        balance > 0.001
          ? `Cobro anulado. Saldo ${money(balance)} — podés volver a cobrar.`
          : `Cobro anulado en ${res.data.number}.`,
      );
    },
  });

  async function requestVoidPayment(sale: SaleDto, paymentId: string) {
    const payment = sale.payments.find((p) => p.id === paymentId);
    if (!payment || payment.status === "VOIDED") return;
    const reason = await askText({
      title: "Anular cobro",
      description: `Se anulará el cobro de ${money(payment.amount)} (${payment.paymentMethod.name}). Podés cargar el monto correcto después.`,
      label: "Motivo (opcional)",
      defaultValue: "Monto incorrecto",
      maxLength: 255,
      confirmLabel: "Anular cobro",
    });
    if (reason === null) return;
    voidPaymentMutation.mutate({
      saleId: sale.id,
      paymentId,
      reason: reason || undefined,
    });
  }

  async function requestCancelOrder(saleId: string) {
    const reason = await askText({
      title: "Cancelar pedido",
      description: "Indicá el motivo de la cancelación. Queda registrado en el historial del pedido.",
      label: "Motivo",
      required: true,
      minLength: 3,
      maxLength: 255,
      confirmLabel: "Cancelar pedido",
    });
    if (!reason) return;
    fulfillmentMutation.mutate({ id: saleId, status: "CANCELLED", note: reason });
  }

  async function requestVoidSale(saleId: string) {
    const reason = await askText({
      title: "Anular venta",
      description: "La venta se anula y el stock vuelve a entrar. Indicá el motivo.",
      label: "Motivo de anulación",
      required: true,
      minLength: 3,
      maxLength: 255,
      confirmLabel: "Anular venta",
    });
    if (!reason) return;
    voidMutation.mutate({ id: saleId, reason });
  }

  const editMutation = useMutation({
    mutationFn: ({
      id,
      draft,
    }: {
      id: string;
      draft: {
        customerName: string;
        phone: string;
        channel: "PICKUP" | "DELIVERY";
        address: string;
        notes: string;
      };
    }) =>
      updateSaleDetails(id, {
        customerName: draft.customerName.trim(),
        phone: draft.phone.trim() || null,
        channel: draft.channel,
        address: draft.channel === "DELIVERY" ? draft.address.trim() || null : null,
        notes: draft.notes.trim() || null,
      }),
    onSuccess: async (res) => {
      setEditModal(null);
      await refreshSales();
      toast.success(`Pedido ${res.data.number} actualizado.`);
    },
  });

  function openEditModal(sale: SaleDto) {
    setEditModal({
      sale,
      customerName: sale.customerName ?? "",
      phone: sale.phone ?? "",
      channel: sale.channel === "DELIVERY" ? "DELIVERY" : "PICKUP",
      address: sale.address ?? "",
      notes: sale.notes ?? "",
    });
  }

  function openPayModal(sale: SaleDto) {
    const first = methods.find((m) => m.code === "CASH") ?? methods[0];
    const balance = sale.balanceDue ?? 0;
    setPayModal({
      sale,
      rows: [emptyPayDraft(first?.code ?? "CASH", moneyInputValue(balance))],
    });
  }

  function submitPayModal() {
    if (!payModal) return;
    const balance = payModal.sale.balanceDue ?? 0;
    const drafts = payModal.rows
      .map((row) => {
        const amount = parseMoneyInput(row.amount);
        return {
          code: row.code,
          amount,
          tendered: row.tendered.trim() ? parseMoneyInput(row.tendered) : undefined,
          confirmed: row.confirmed,
          notes:
            row.code === "CREDIT"
              ? buildCreditFinanceNote(amount, row.cardInterestPct)
              : null,
        };
      })
      .filter((row) => row.amount > 0);
    if (drafts.length === 0) {
      toast.warning("Ingresá al menos un monto mayor a 0.");
      return;
    }
    const sum = roundMoney(drafts.reduce((s, row) => s + row.amount, 0));
    if (sum > balance + 0.001) {
      toast.warning(`La suma de cobros (${money(sum)}) supera el saldo (${money(balance)}).`);
      return;
    }
    if (drafts.some((row) => row.code === "ACCOUNT") && !payModal.sale.customerId) {
      toast.warning("Cuenta corriente requiere un cliente asociado a la venta.");
      return;
    }
    payMutation.mutate({
      id: payModal.sale.id,
      drafts,
    });
  }

  function confirmSale() {
    if (!shift) {
      toast.warning("Abrí un turno de caja para vender.");
      return;
    }
    if (cart.length === 0) {
      toast.warning("El carrito está vacío.");
      return;
    }
    const payRows = payments
      .filter((p) => parseMoneyInput(p.amount) > 0)
      .map((p) => {
        const amount = parseMoneyInput(p.amount);
        return {
          paymentMethodCode: p.code,
          amount,
          tenderedAmount: p.tendered.trim()
            ? parseMoneyInput(p.tendered)
            : undefined,
          confirmed: p.confirmed,
          notes:
            p.code === "CREDIT"
              ? buildCreditFinanceNote(amount, p.cardInterestPct)
              : null,
        };
      });
    const isOrder = saleKind === "ORDER";
    const paidNow = roundMoney(payRows.reduce((sum, p) => sum + p.amount, 0));
    if (!isOrder && payRows.length === 0) {
      toast.warning("Cargá al menos un pago.");
      return;
    }
    if (!isOrder && Math.abs(paidNow - total) > 0.001) {
      toast.warning(`En venta normal los pagos deben sumar el total (${money(total)}).`);
      return;
    }
    if (payRows.some((p) => p.paymentMethodCode === "ACCOUNT") && !customerId) {
      toast.warning("Elegí un cliente para vender en cuenta corriente.");
      return;
    }
    const selectedCustomer = customers.find((c) => c.id === customerId);
    const resolvedName = (customerName || selectedCustomer?.name || "").trim();
    const orderPhone = selectedCustomer?.phone?.trim() || null;
    const orderAddress = selectedCustomer?.notes?.trim() || null;
    if (isOrder) {
      if (!resolvedName) {
        toast.warning("El pedido requiere nombre del cliente.");
        return;
      }
      if (channel === "DELIVERY" && !orderAddress) {
        toast.warning(
          "Para delivery el cliente necesita dirección en sus notas. Editá el cliente o usá retiro.",
        );
        return;
      }
      if (paidNow > total + 0.001) {
        toast.warning("Los pagos no pueden superar el total del pedido.");
        return;
      }
    }
    saleMutation.mutate({
      saleKind,
      ...(isOrder
        ? {
            channel,
            phone: orderPhone,
            address: channel === "DELIVERY" ? orderAddress : null,
          }
        : {}),
      items: cart.map((line) => ({
        productId: line.product.id,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        itemType: line.itemType,
        saleMode: line.saleMode,
        sandwichRecipeId: line.sandwichRecipeId,
        sandwichMode: line.sandwichMode,
        sandwichExtras:
          line.itemType === "SANDWICH_MADE_TO_ORDER" && line.extras?.length
            ? line.extras.map((e) => ({
                ingredientId: e.ingredientId,
                quantity: e.quantity,
                unitPrice: e.unitPrice,
              }))
            : undefined,
      })),
      payments: payRows,
      discountAmount: discount || undefined,
      surchargeAmount: surcharge || undefined,
      customerId: customerId || null,
      customerName: resolvedName || null,
      idempotencyKey: `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    });
  }

  async function reprintSale(saleId: string) {
    if (!allowReprint) {
      toast.warning("La reimpresión de tickets está deshabilitada en Configuración.");
      return;
    }
    const ticket = await getSaleTicket(saleId);
    setAllowReprint(ticket.data.allowTicketReprint !== false);
    if (ticket.data.allowTicketReprint === false) {
      toast.warning("La reimpresión de tickets está deshabilitada en Configuración.");
      return;
    }
    openTicketPrint(buildTicketHtml(ticket.data));
    toast.success("Ticket enviado a impresión.");
  }

  const mutationError =
    openShiftMutation.error ||
    saleMutation.error ||
    voidMutation.error ||
    fulfillmentMutation.error ||
    payMutation.error ||
    voidPaymentMutation.error ||
    editMutation.error ||
    whatsappMutation.error;

  useEffect(() => {
    if (!(mutationError instanceof ApiClientError)) {
      lastMutationErrorRef.current = null;
      return;
    }
    if (lastMutationErrorRef.current === mutationError.message) return;
    lastMutationErrorRef.current = mutationError.message;
    toast.error(mutationError.message);
  }, [mutationError]);

  function renderSandwichCard(product: PosCatalogItem) {
    return (
      <div
        key={product.id}
        className={cn(
          "group relative flex min-h-[6.5rem] flex-col rounded-2xl border border-border bg-card p-2.5 text-left shadow-sm transition",
          "hover:-translate-y-0.5 hover:border-accent hover:shadow-md",
          "ring-1 ring-accent/35",
        )}
      >
        <button
          type="button"
          onClick={() => addProduct(product)}
          className="flex min-h-0 flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]"
        >
          <p className="line-clamp-2 text-sm font-medium leading-snug group-hover:text-primary">
            {product.name}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {product.brand.code} · Sándwich
          </p>
          <div className="mt-auto flex items-end justify-between gap-2 pt-2">
            <span className="font-display text-base text-primary">
              {money(product.sandwichRecipe?.finalPrice ?? product.salePrice)}
            </span>
            <span className="max-w-[45%] text-right text-[10px] leading-tight text-muted-foreground">
              {stockLabel(product)}
            </span>
          </div>
        </button>
        <button
          type="button"
          className="absolute top-2 right-2 rounded-md bg-background/90 p-1.5 text-muted-foreground shadow-sm ring-1 ring-border transition hover:text-primary"
          title="Personalizar esta venta"
          aria-label={`Personalizar ${product.name}`}
          onClick={(e) => {
            e.stopPropagation();
            openCustomizeSandwich(product);
          }}
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  function renderCartLines() {
    if (cart.length === 0) {
      return (
        <div className="flex h-full min-h-[6rem] items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-3 py-4 text-center">
          <ShoppingCart className="h-4 w-4 shrink-0 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">El carrito está vacío</p>
        </div>
      );
    }
    return (
      <div className="space-y-1">
        {cart.map((line) => {
          const decimal =
            Boolean(line.product.baseUnit.allowsDecimal) || line.saleMode === "WEIGHT";
          const stepable = lineAllowsStep(line);
          const isSandwich = line.itemType === "SANDWICH_MADE_TO_ORDER";
          const hasExtras = Boolean(line.extras?.length);
          return (
            <div
              key={line.key}
              className={cn(
                "rounded-md border bg-background/80 px-2 py-1.5 transition",
                hasExtras
                  ? "border-accent/45 bg-accent/5"
                  : "border-border/80",
                isSandwich
                  ? "cursor-pointer hover:border-accent/50 hover:bg-accent/5 active:bg-accent/10"
                  : "hover:border-accent/40",
              )}
              onClick={() => {
                if (isSandwich) openCustomizeSandwich(line.product, line);
              }}
              onKeyDown={(e) => {
                if (!isSandwich) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openCustomizeSandwich(line.product, line);
                }
              }}
              role={isSandwich ? "button" : undefined}
              tabIndex={isSandwich ? 0 : undefined}
              aria-label={isSandwich ? `Personalizar ${line.product.name}` : undefined}
            >
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <p className="truncate text-sm font-medium leading-snug">
                      {line.product.name}
                    </p>
                    {hasExtras && (
                      <span className="shrink-0 rounded-md bg-accent/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                        Con extras
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {money(line.unitPrice)}
                    {line.saleMode === "UNIT" ? "/u" : ""}
                    {line.saleMode === "WEIGHT" ? `/${line.product.baseUnit.symbol}` : ""}
                    {isSandwich ? " · Sándwich" : ""}
                    {isSandwich && !hasExtras ? " · tocar para agregar" : ""}
                  </p>
                </div>
                {stepable ? (
                  <div
                    className="inline-flex shrink-0 items-center rounded-md border border-border bg-card"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="flex h-7 w-7 items-center justify-center rounded-l-md transition hover:bg-muted active:scale-95"
                      aria-label="Restar"
                      onClick={() => updateLineQty(line.key, line.quantity - 1)}
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="min-w-6 px-0.5 text-center text-xs font-semibold tabular-nums">
                      {formatQtyDisplay(line.quantity, false, 0)}
                    </span>
                    <button
                      type="button"
                      className="flex h-7 w-7 items-center justify-center rounded-r-md transition hover:bg-muted active:scale-95"
                      aria-label="Sumar"
                      onClick={() => updateLineQty(line.key, line.quantity + 1)}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums">
                    {formatQtyDisplay(line.quantity, decimal, decimal ? 3 : 4)}{" "}
                    {line.product.baseUnit.symbol}
                  </span>
                )}
                <span className="w-[4.25rem] shrink-0 text-right font-display text-xs font-semibold text-primary tabular-nums">
                  {money(line.unitPrice * line.quantity)}
                </span>
                <button
                  type="button"
                  aria-label="Quitar"
                  className="shrink-0 rounded-md p-1 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCart((prev) => prev.filter((l) => l.key !== line.key));
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {hasExtras && line.extras && (
                <ul className="mt-1 space-y-0.5 border-t border-accent/25 pt-1">
                  {line.extras.map((e) => (
                    <li
                      key={`${line.key}-${e.ingredientId}`}
                      className="flex justify-between gap-2 text-[11px] text-muted-foreground"
                    >
                      <span className="truncate">
                        +{formatQtyDisplay(e.quantity, e.allowsDecimal, e.allowsDecimal ? 3 : 0)}{" "}
                        {e.unitLabel} {e.name}
                      </span>
                      <span className="shrink-0 tabular-nums text-foreground/80">
                        {money(roundMoney(e.quantity * e.unitPrice) * line.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  function renderSaleKindToggle(compact = false) {
    return (
      <div
        className={cn(
          "grid shrink-0 grid-cols-2 gap-1 rounded-lg border border-border bg-background p-0.5",
          compact ? "min-w-[11.5rem]" : "min-w-[13.5rem]",
        )}
      >
        <Button
          size="sm"
          variant={saleKind === "COUNTER" ? "default" : "ghost"}
          className={cn(compact ? "h-8 px-2 text-[11px]" : "h-9 px-2.5 text-xs")}
          onClick={() => changeSaleKind("COUNTER")}
        >
          Venta normal
        </Button>
        <Button
          size="sm"
          variant={saleKind === "ORDER" ? "default" : "ghost"}
          className={cn(compact ? "h-8 px-2 text-[11px]" : "h-9 px-2.5 text-xs")}
          onClick={() => changeSaleKind("ORDER")}
        >
          Pedido
        </Button>
      </div>
    );
  }

  function renderCheckoutForm(opts?: { showConfirm?: boolean; compact?: boolean }) {
    const showConfirm = opts?.showConfirm !== false;
    const compact = opts?.compact === true;
    const inputClass = compact ? fieldCompactClass : fieldClass;

    return (
      <div className={cn(compact ? "space-y-2" : "space-y-3")}>
        {saleKind === "ORDER" && (
          <div className="grid grid-cols-2 gap-1.5">
            {(["PICKUP", "DELIVERY"] as const).map((c) => (
              <Button
                key={c}
                size="sm"
                variant={channel === c ? "default" : "outline"}
                className={compact ? "h-7 text-xs" : "h-8 text-xs"}
                onClick={() => setChannel(c)}
              >
                {c === "PICKUP" ? "Retiro" : "Delivery"}
              </Button>
            ))}
          </div>
        )}

        <CustomerSearchField
          customers={customers}
          customerId={customerId}
          customerName={customerName}
          compact={compact}
          onSelect={(c) => {
            if (!c) {
              setCustomerId("");
              return;
            }
            setCustomerId(c.id);
            setCustomerName(c.name);
          }}
          onNameChange={(name) => {
            setCustomerName(name);
            if (customerId) setCustomerId("");
          }}
        />

        {canDiscount && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">Ajuste</span>
            <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border bg-background p-0.5">
              <button
                type="button"
                className={cn(
                  "rounded px-2 py-1 text-[11px] font-medium transition",
                  adjustmentMode === "discount"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setAdjustmentMode("discount")}
              >
                Descuento
              </button>
              <button
                type="button"
                className={cn(
                  "rounded px-2 py-1 text-[11px] font-medium transition",
                  adjustmentMode === "interest"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setAdjustmentMode("interest")}
              >
                Interés
              </button>
            </div>
          </div>
          <div className="relative">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
              $
            </span>
            <input
              className={cn(inputClass, compact ? "h-9 pl-6" : "h-10 pl-6")}
              inputMode="numeric"
              value={adjustmentAmount}
              onChange={(e) => setAdjustmentAmount(formatMoneyTyping(e.target.value))}
              placeholder={adjustmentMode === "discount" ? "0,00 descuento" : "0,00 interés"}
              aria-label={adjustmentMode === "discount" ? "Descuento" : "Interés"}
            />
          </div>
        </div>
        )}

        <div className="overflow-hidden rounded-xl border border-primary/25 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent px-3 py-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>Subtotal</span>
            <span className="tabular-nums">{money(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-emerald-700">
              <span>Descuento</span>
              <span className="tabular-nums">−{money(discount)}</span>
            </div>
          )}
          {surcharge > 0 && (
            <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-amber-700">
              <span>Interés</span>
              <span className="tabular-nums">+{money(surcharge)}</span>
            </div>
          )}
          <div className="mt-1.5 flex items-end justify-between gap-2 border-t border-primary/15 pt-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-primary">
              Total
            </span>
            <span className="font-display text-2xl font-semibold leading-none text-primary tabular-nums">
              {money(total)}
            </span>
          </div>
        </div>

        <div className={cn(compact ? "space-y-1.5" : "space-y-2")}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              {saleKind === "ORDER" ? "Pagos (opcional)" : "Pagos"}
            </span>
            <button
              type="button"
              className="text-[11px] font-medium text-primary underline-offset-2 hover:underline"
              onClick={() => {
                const paidNow = payments.reduce(
                  (sum, row) => sum + parseMoneyInput(row.amount),
                  0,
                );
                const remaining = Math.max(0, roundMoney(total - paidNow));
                const m = methods[0];
                setPayments((prev) => [
                  ...prev,
                  emptyPayDraft(
                    m?.code ?? "CASH",
                    remaining > 0 ? moneyInputValue(remaining) : "",
                  ),
                ]);
              }}
            >
              + medio
            </button>
          </div>
          {payments.map((pay, index) => {
            const method = methods.find((m) => m.code === pay.code);
            const payAmount = parseMoneyInput(pay.amount);
            const customerTotal =
              pay.code === "CREDIT"
                ? creditCustomerTotal(payAmount, pay.cardInterestPct)
                : null;
            return (
              <div key={index} className="space-y-1">
                <div
                  className={cn(
                    "grid gap-1.5",
                    method?.isCash
                      ? "grid-cols-[minmax(0,6.75rem)_minmax(0,1fr)_minmax(0,5rem)_auto]"
                      : "grid-cols-[minmax(0,6.75rem)_minmax(0,1fr)_auto]",
                  )}
                >
                  <select
                    className={cn(inputClass, "min-w-0")}
                    value={pay.code}
                    aria-label="Medio de pago"
                    onChange={(e) => {
                      const code = e.target.value;
                      setPayments((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? {
                                ...row,
                                code,
                                confirmed: true,
                                cardInterestPct:
                                  code === "CREDIT" ? row.cardInterestPct : "",
                              }
                            : row,
                        ),
                      );
                    }}
                  >
                    {methods.map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <input
                    className={cn(inputClass, "min-w-0 font-semibold tabular-nums")}
                    inputMode="numeric"
                    value={pay.amount}
                    onChange={(e) =>
                      setPayments((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? { ...row, amount: formatMoneyTyping(e.target.value) }
                            : row,
                        ),
                      )
                    }
                    placeholder="0,00"
                    aria-label="Monto"
                  />
                  {method?.isCash && (
                    <input
                      className={cn(inputClass, "min-w-0 tabular-nums")}
                      inputMode="numeric"
                      value={pay.tendered}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((row, i) =>
                            i === index
                              ? { ...row, tendered: formatMoneyTyping(e.target.value) }
                              : row,
                          ),
                        )
                      }
                      placeholder="Recibido"
                      aria-label="Efectivo recibido"
                    />
                  )}
                  <button
                    type="button"
                    aria-label="Quitar medio"
                    className="rounded-md p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                    disabled={payments.length <= 1}
                    onClick={() =>
                      setPayments((prev) => prev.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {pay.code === "CREDIT" && (
                  <div className="rounded-lg border border-accent/25 bg-accent/10 px-2.5 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex min-w-[7rem] flex-1 items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="shrink-0">Interés %</span>
                        <input
                          className={cn(inputClass, "h-8 max-w-[5.5rem] tabular-nums")}
                          inputMode="decimal"
                          value={pay.cardInterestPct}
                          onChange={(e) =>
                            setPayments((prev) =>
                              prev.map((row, i) =>
                                i === index
                                  ? {
                                      ...row,
                                      cardInterestPct: formatQtyTyping(
                                        e.target.value,
                                        true,
                                        2,
                                      ),
                                    }
                                  : row,
                              ),
                            )
                          }
                          placeholder="0"
                          aria-label="Interés de tarjeta informativo"
                        />
                      </label>
                      {customerTotal != null ? (
                        <p className="text-[11px] text-foreground">
                          Al cliente:{" "}
                          <strong className="tabular-nums">{money(customerTotal)}</strong>
                          <span className="text-muted-foreground">
                            {" "}
                            · sistema {money(payAmount)}
                          </span>
                        </p>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          Opcional: solo para informar al cliente. No cambia el total.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {(() => {
            const paidNow = roundMoney(
              payments.reduce((sum, row) => sum + parseMoneyInput(row.amount), 0),
            );
            const remaining = roundMoney(Math.max(0, total - paidNow));
            if (saleKind === "ORDER") {
              return (
                <p className="text-[11px] text-muted-foreground">
                  {paidNow > 0
                    ? `Se cobra ahora ${money(paidNow)}${
                        remaining > 0.001 ? ` · queda ${money(remaining)}` : " · queda pagado"
                      }`
                    : "Podés confirmar sin cobrar y registrar pagos después."}
                </p>
              );
            }
            if (Math.abs(paidNow - total) > 0.001 && paidNow > 0) {
              return (
                <p className="text-[11px] text-amber-700">
                  La suma de pagos debe coincidir con el total ({money(total)}).
                  {remaining > 0.001 ? ` Faltan ${money(remaining)}.` : ""}
                </p>
              );
            }
            return null;
          })()}
        </div>

        {showConfirm && (
          <Button
            className={cn("w-full shadow-sm", compact ? "h-10 text-sm" : "h-12 text-base")}
            disabled={!canSell || saleMutation.isPending || cart.length === 0}
            onClick={confirmSale}
          >
            {saleKind === "ORDER"
              ? saleMutation.isPending
                ? "Guardando…"
                : `Confirmar · ${money(total)}`
              : saleMutation.isPending
                ? "Cobrando…"
                : `Cobrar · ${money(total)}`}
          </Button>
        )}
        {lastSale && !compact && (
          <p className="text-center text-xs text-muted-foreground">
            Última: {lastSale.number} · {money(lastSale.total)}
          </p>
        )}
      </div>
    );
  }

  function saleStatusLabel(sale: SaleDto) {
    if (sale.status === "VOIDED") return "Anulada";
    if (sale.saleKind === "ORDER" && sale.fulfillmentStatus) {
      return FULFILLMENT_STATUS_LABELS[sale.fulfillmentStatus];
    }
    if (sale.status === "OPEN") return "Abierta";
    return "Completada";
  }

  function orderFulfillmentStyle(status: SaleDto["fulfillmentStatus"]) {
    switch (status) {
      case "PENDING":
        return {
          card: "border-amber-400/50 bg-gradient-to-br from-amber-50 to-card shadow-[inset_4px_0_0_0_rgb(245_158_11)]",
          badge: "bg-amber-500/15 text-amber-800",
          label: "Por armar",
        };
      case "PREPARING":
        return {
          card: "border-sky-400/45 bg-gradient-to-br from-sky-50 to-card shadow-[inset_4px_0_0_0_rgb(14_165_233)]",
          badge: "bg-sky-500/15 text-sky-800",
          label: "Preparando",
        };
      case "READY":
        return {
          card: "border-emerald-400/50 bg-gradient-to-br from-emerald-50 to-card shadow-[inset_4px_0_0_0_rgb(16_185_129)]",
          badge: "bg-emerald-500/15 text-emerald-800",
          label: "Listo",
        };
      case "DELIVERED":
        return {
          card: "border-border bg-muted/30 shadow-[inset_4px_0_0_0_rgb(156_163_175)]",
          badge: "bg-muted text-muted-foreground",
          label: "Entregado",
        };
      case "CANCELLED":
        return {
          card: "border-destructive/35 bg-destructive/5 shadow-[inset_4px_0_0_0_rgb(159_45_45)]",
          badge: "bg-destructive/10 text-destructive",
          label: "Cancelado",
        };
      default:
        return {
          card: "border-border bg-card",
          badge: "bg-muted text-muted-foreground",
          label: "Pedido",
        };
    }
  }

  function paymentBadge(sale: SaleDto) {
    const balance = sale.balanceDue ?? 0;
    if (sale.paymentStatus === "PAID") {
      return {
        className: "bg-emerald-500/15 text-emerald-800",
        text: "Pagado",
      };
    }
    if (sale.paymentStatus === "PARTIAL") {
      return {
        className: "bg-amber-500/15 text-amber-800",
        text: `Parcial · falta ${money(balance)}`,
      };
    }
    return {
      className: "bg-rose-500/15 text-rose-800",
      text: "Sin pagar",
    };
  }

  function renderOrderCards({
    sales,
    loading,
    emptyText,
    page,
    totalPages,
    total,
    onPageChange,
  }: {
    sales: SaleDto[];
    loading: boolean;
    emptyText: string;
    page: number;
    totalPages: number;
    total: number;
    onPageChange: (page: number) => void;
  }) {
    const sorted = [...sales].sort((a, b) => {
      const rank: Record<string, number> = {
        PENDING: 0,
        PREPARING: 1,
        READY: 2,
        DELIVERED: 3,
        CANCELLED: 4,
      };
      const ra = rank[a.fulfillmentStatus ?? ""] ?? 9;
      const rb = rank[b.fulfillmentStatus ?? ""] ?? 9;
      if (ra !== rb) return ra - rb;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4">
          {loading && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-44 rounded-2xl" />
              ))}
            </div>
          )}
          {!loading && sorted.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border px-4 py-16 text-center text-sm text-muted-foreground">
              {emptyText}
            </div>
          )}
          {!loading && sorted.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {sorted.map((sale) => {
                const style = orderFulfillmentStyle(sale.fulfillmentStatus);
                const pay = paymentBadge(sale);
                const previewItems = sale.items.slice(0, 3);
                const moreCount = Math.max(0, sale.items.length - previewItems.length);
                return (
                  <button
                    key={sale.id}
                    type="button"
                    onClick={() => setDetailSaleId(sale.id)}
                    className={cn(
                      "flex min-h-[11.5rem] flex-col rounded-2xl border p-3.5 text-left shadow-sm transition",
                      "hover:-translate-y-0.5 hover:shadow-md active:scale-[0.99]",
                      style.card,
                      detailSaleId === sale.id && "ring-2 ring-primary/30",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold tracking-tight">{sale.number}</p>
                        <p className="mt-0.5 truncate text-sm font-medium">
                          {sale.customerName || "Sin cliente"}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
                            style.badge,
                          )}
                        >
                          {style.label}
                        </span>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {new Date(sale.createdAt).toLocaleTimeString("es-AR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className="rounded-md bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        {sale.channel ? SALE_CHANNEL_LABELS[sale.channel] : "Pedido"}
                      </span>
                      <span
                        className={cn(
                          "rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                          pay.className,
                        )}
                      >
                        {pay.text}
                      </span>
                    </div>

                    <ul className="mt-2.5 min-h-0 flex-1 space-y-1">
                      {previewItems.map((item) => (
                        <li
                          key={item.id}
                          className="truncate text-xs text-foreground/90"
                        >
                          <span className="font-semibold tabular-nums">
                            {formatQtyDisplay(item.quantity, true, 3)}
                          </span>{" "}
                          {item.productName}
                          {(item.modifiers?.length ?? 0) > 0 ? (
                            <span className="text-muted-foreground">
                              {" "}
                              · +{item.modifiers!.length} extra
                              {item.modifiers!.length === 1 ? "" : "s"}
                            </span>
                          ) : null}
                        </li>
                      ))}
                      {moreCount > 0 && (
                        <li className="text-[11px] text-muted-foreground">
                          +{moreCount} ítem{moreCount === 1 ? "" : "s"} más
                        </li>
                      )}
                      {sale.items.length === 0 && (
                        <li className="text-xs text-muted-foreground">Sin ítems</li>
                      )}
                    </ul>

                    <div className="mt-3 flex items-end justify-between gap-2 border-t border-border/60 pt-2">
                      <span className="text-[11px] text-muted-foreground">
                        {sale.items.length} ítem{sale.items.length === 1 ? "" : "s"}
                      </span>
                      <span className="font-display text-lg font-semibold text-primary tabular-nums">
                        {money(sale.total)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <ListPagination
          page={page}
          totalPages={totalPages}
          total={total}
          label={total === 1 ? "pedido" : "pedidos"}
          onPageChange={onPageChange}
          compact
        />
      </div>
    );
  }

  function renderSales({
    sales,
    loading,
    emptyText,
    mode,
    page,
    totalPages,
    total,
    onPageChange,
  }: {
    sales: SaleDto[];
    loading: boolean;
    emptyText: string;
    mode: "orders" | "history";
    page: number;
    totalPages: number;
    total: number;
    onPageChange: (page: number) => void;
  }) {
    if (mode === "orders") {
      return renderOrderCards({
        sales,
        loading,
        emptyText,
        page,
        totalPages,
        total,
        onPageChange,
      });
    }

    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-muted/90 text-muted-foreground backdrop-blur-sm">
                <tr>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Fecha</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Nº</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Tipo</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Cliente</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Pago</th>
                  <th className="px-3 py-2.5 font-medium sm:px-4">Estado</th>
                  <th className="px-3 py-2.5 text-right font-medium sm:px-4">Total</th>
                </tr>
              </thead>
              <tbody>
                {loading && <SkeletonTableRows rows={8} cols={7} />}
                {!loading &&
                  sales.map((sale) => {
                    const isOrder = sale.saleKind === "ORDER";
                    const balance = sale.balanceDue ?? 0;
                    return (
                      <tr
                        key={sale.id}
                        className={cn(
                          "cursor-pointer border-t border-border transition-colors",
                          sale.status === "VOIDED"
                            ? "bg-destructive/5 hover:bg-destructive/10"
                            : "hover:bg-accent/10",
                          detailSaleId === sale.id && "bg-accent/15",
                        )}
                        onClick={() => setDetailSaleId(sale.id)}
                      >
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
                          {new Date(sale.createdAt).toLocaleString("es-AR", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="px-3 py-2.5 font-medium tabular-nums sm:px-4">
                          {sale.number}
                        </td>
                        <td className="px-3 py-2.5 sm:px-4">
                          <span
                            className={cn(
                              "inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                              isOrder
                                ? "bg-accent/15 text-primary"
                                : "bg-muted text-muted-foreground",
                            )}
                          >
                            {SALE_KIND_LABELS[sale.saleKind]}
                            {isOrder && sale.channel
                              ? ` · ${SALE_CHANNEL_LABELS[sale.channel]}`
                              : ""}
                          </span>
                        </td>
                        <td className="max-w-[10rem] truncate px-3 py-2.5 sm:max-w-[14rem] sm:px-4">
                          <span className="font-medium">{sale.customerName || "Sin cliente"}</span>
                          {sale.phone ? (
                            <span className="block truncate text-[11px] text-muted-foreground">
                              {sale.phone}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 sm:px-4">
                          <span className="text-xs">
                            {SALE_PAYMENT_STATUS_LABELS[sale.paymentStatus]}
                          </span>
                          {balance > 0.001 && sale.status !== "VOIDED" ? (
                            <span className="block text-[11px] text-amber-700 tabular-nums">
                              Saldo {money(balance)}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 sm:px-4">
                          <span
                            className={cn(
                              "inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                              sale.status === "VOIDED"
                                ? "bg-destructive/10 text-destructive"
                                : "bg-muted text-muted-foreground",
                            )}
                          >
                            {saleStatusLabel(sale)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-display font-semibold text-primary tabular-nums sm:px-4">
                          {money(sale.total)}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
            {!loading && sales.length === 0 && (
              <p className="px-4 py-14 text-center text-sm text-muted-foreground">{emptyText}</p>
            )}
        </div>
        <ListPagination
          page={page}
          totalPages={totalPages}
          total={total}
          label={total === 1 ? "venta" : "ventas"}
          onPageChange={onPageChange}
        />
      </div>
    );
  }

  function renderSaleDetailModal() {
    const sale = detailSale;
    if (!sale) return null;
    const busy =
      fulfillmentMutation.isPending ||
      voidMutation.isPending ||
      payMutation.isPending ||
      voidPaymentMutation.isPending ||
      editMutation.isPending;
    const isOrder = sale.saleKind === "ORDER";
    const nextStatuses =
      isOrder && sale.status === "OPEN" && sale.fulfillmentStatus
        ? FULFILLMENT_STATUS_TRANSITIONS[sale.fulfillmentStatus]
        : [];
    const advance = nextStatuses.filter((s) => s !== "CANCELLED");
    const canCancelOrder = nextStatuses.includes("CANCELLED");
    const balance = sale.balanceDue ?? 0;
    const showCollect = canSell && sale.status !== "VOIDED" && balance > 0.001;
    const paid = sale.paidAmount ?? sale.payments
      .filter((p) => p.status === "CONFIRMED")
      .reduce((sum, p) => sum + p.amount, 0);

    const fulfillStyle = isOrder ? orderFulfillmentStyle(sale.fulfillmentStatus) : null;
    const payInfo = paymentBadge(sale);

    return (
      <Modal
        open={Boolean(detailSaleId)}
        onClose={() => setDetailSaleId(null)}
        title={sale.number}
        description={`${SALE_KIND_LABELS[sale.saleKind]}${
          isOrder && sale.channel ? ` · ${SALE_CHANNEL_LABELS[sale.channel]}` : ""
        } · ${new Date(sale.createdAt).toLocaleString("es-AR")}`}
        size="lg"
        footer={
          <div className="flex flex-col gap-2">
            {canSell && advance.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                {advance.map((status) => (
                  <Button
                    key={status}
                    disabled={busy}
                    onClick={() => fulfillmentMutation.mutate({ id: sale.id, status })}
                  >
                    Marcar: {FULFILLMENT_STATUS_LABELS[status]}
                  </Button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {sale.status !== "VOIDED" && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void reprintSale(sale.id).catch((err) =>
                        toast.error(
                          err instanceof Error ? err.message : "No se pudo reimprimir",
                        ),
                      );
                    }}
                  >
                    Ticket
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={whatsappMutation.isPending}
                    onClick={() => whatsappMutation.mutate(sale.id)}
                  >
                    WhatsApp
                  </Button>
                </>
              )}
              {showCollect && (
                <Button size="sm" disabled={busy} onClick={() => openPayModal(sale)}>
                  Cobrar {money(balance)}
                </Button>
              )}
              {canSell && isOrder && sale.status === "OPEN" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => openEditModal(sale)}
                >
                  Editar
                </Button>
              )}
              {canSell && canCancelOrder && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive"
                  disabled={busy}
                  onClick={() => void requestCancelOrder(sale.id)}
                >
                  Cancelar pedido
                </Button>
              )}
              {canVoid && sale.status === "COMPLETED" && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive"
                  disabled={busy}
                  onClick={() => void requestVoidSale(sale.id)}
                >
                  Anular venta
                </Button>
              )}
            </div>
            <Button type="button" variant="outline" className="w-full" onClick={() => setDetailSaleId(null)}>
              Cerrar
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {isOrder && fulfillStyle && (
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5",
                fulfillStyle.card,
              )}
            >
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Preparación
                </p>
                <p className="font-semibold">{fulfillStyle.label}</p>
              </div>
              <span
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-semibold",
                  payInfo.className,
                )}
              >
                {payInfo.text}
              </span>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-muted/20 px-3 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Cliente
              </p>
              <p className="mt-0.5 font-medium">{sale.customerName || "Sin cliente"}</p>
              {sale.phone && (
                <p className="text-xs text-muted-foreground">{sale.phone}</p>
              )}
              {isOrder && sale.channel === "DELIVERY" && sale.address && (
                <p className="mt-1 text-xs text-muted-foreground">{sale.address}</p>
              )}
            </div>
            <div className="rounded-xl border border-border bg-muted/20 px-3 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Estado
              </p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <span
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium",
                    fulfillStyle?.badge ??
                      (sale.status === "VOIDED"
                        ? "bg-destructive/10 text-destructive"
                        : "bg-accent/15 text-primary"),
                  )}
                >
                  {isOrder && fulfillStyle ? fulfillStyle.label : saleStatusLabel(sale)}
                </span>
                <span
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium",
                    payInfo.className,
                  )}
                >
                  {payInfo.text}
                </span>
              </div>
              {sale.voidReason && (
                <p className="mt-1.5 text-xs text-destructive">Motivo: {sale.voidReason}</p>
              )}
              {sale.notes && (
                <p className="mt-1.5 text-xs text-muted-foreground">Notas: {sale.notes}</p>
              )}
            </div>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {isOrder ? "Para preparar" : "Ítems"}
            </p>
            <ul className="overflow-hidden rounded-xl border border-border">
              {sale.items.map((item, index) => (
                <li
                  key={item.id}
                  className={cn(
                    "px-3 py-3",
                    index > 0 && "border-t border-border",
                    isOrder && "bg-card",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className={cn("font-semibold", isOrder ? "text-base" : "text-sm")}>
                        <span className="mr-1.5 inline-flex min-w-8 justify-center rounded-md bg-primary/10 px-1.5 py-0.5 text-primary tabular-nums">
                          {formatQtyDisplay(item.quantity, true, 3)}
                        </span>
                        {item.productName}
                        {item.itemType === "SANDWICH_MADE_TO_ORDER" ? (
                          <span className="ml-1 text-xs font-normal text-muted-foreground">
                            · Sándwich
                          </span>
                        ) : null}
                      </p>
                      {!isOrder && (
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                          {money(item.unitPrice)} / {item.unitLabel}
                        </p>
                      )}
                      {isOrder && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {item.unitLabel}
                          {item.brandName ? ` · ${item.brandName}` : ""}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">
                      {money(item.lineTotal)}
                    </span>
                  </div>
                  {(item.modifiers?.length ?? 0) > 0 && (
                    <ul className="mt-2 space-y-1 rounded-lg bg-accent/10 px-2.5 py-2">
                      {item.modifiers!.map((m) => (
                        <li
                          key={m.id}
                          className="flex justify-between gap-2 text-sm text-primary"
                        >
                          <span>
                            +{formatQtyDisplay(m.quantity, true, 3)} {m.unitLabel}{" "}
                            <strong>{m.ingredientName}</strong>
                          </span>
                          <span className="tabular-nums text-muted-foreground">
                            {money(m.lineTotal)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {item.notes && !(item.modifiers?.length) ? (
                    <p className="mt-1 text-xs text-muted-foreground">{item.notes}</p>
                  ) : null}
                </li>
              ))}
              {sale.items.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-muted-foreground">
                  Sin ítems.
                </li>
              )}
            </ul>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Pagos
              </p>
              <ul className="space-y-1.5 rounded-xl border border-border bg-muted/15 px-3 py-2.5">
                {sale.payments.length === 0 ? (
                  <li className="text-xs text-muted-foreground">Sin pagos registrados.</li>
                ) : (
                  sale.payments.map((p) => {
                    const isVoided = p.status === "VOIDED";
                    return (
                      <li
                        key={p.id}
                        className={cn(
                          "flex items-center justify-between gap-2 text-sm",
                          isVoided && "opacity-60",
                        )}
                      >
                        <span className="min-w-0">
                          <span className="truncate">
                            <span className={cn(isVoided && "line-through")}>
                              {p.paymentMethod.name}
                            </span>
                            <span className="ml-1 text-[11px] text-muted-foreground">
                              · {isVoided ? "Anulado" : p.status}
                            </span>
                          </span>
                          {p.notes ? (
                            <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                              {p.notes}
                            </span>
                          ) : null}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={cn(
                              "font-medium tabular-nums",
                              isVoided && "line-through",
                            )}
                          >
                            {money(p.amount)}
                            {!isVoided &&
                            p.changeAmount != null &&
                            p.changeAmount > 0
                              ? ` · vuelto ${money(p.changeAmount)}`
                              : ""}
                          </span>
                          {!isVoided &&
                            sale.status !== "VOIDED" &&
                            canSell && (
                              <button
                                type="button"
                                aria-label="Anular cobro"
                                title="Anular cobro"
                                disabled={busy}
                                className="rounded-md p-1 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                                onClick={() => requestVoidPayment(sale, p.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                        </span>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>

            <div className="rounded-xl border border-primary/20 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent px-3 py-2.5">
              <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                <span>Subtotal</span>
                <span className="tabular-nums">{money(sale.subtotal)}</span>
              </div>
              {sale.discountAmount > 0 && (
                <div className="mt-0.5 flex justify-between gap-2 text-xs text-emerald-700">
                  <span>Descuento</span>
                  <span className="tabular-nums">−{money(sale.discountAmount)}</span>
                </div>
              )}
              {(sale.surchargeAmount ?? 0) > 0 && (
                <div className="mt-0.5 flex justify-between gap-2 text-xs text-amber-700">
                  <span>Interés</span>
                  <span className="tabular-nums">+{money(sale.surchargeAmount ?? 0)}</span>
                </div>
              )}
              <div className="mt-0.5 flex justify-between gap-2 text-xs text-muted-foreground">
                <span>Pagado</span>
                <span className="tabular-nums">{money(paid)}</span>
              </div>
              {balance > 0.001 && sale.status !== "VOIDED" && (
                <div className="mt-0.5 flex justify-between gap-2 text-xs text-amber-700">
                  <span>Saldo</span>
                  <span className="tabular-nums">{money(balance)}</span>
                </div>
              )}
              <div className="mt-2 flex items-end justify-between gap-2 border-t border-primary/15 pt-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-primary">
                  Total
                </span>
                <span className="font-display text-2xl font-semibold text-primary tabular-nums">
                  {money(sale.total)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Modal>
    );
  }

  const tabs: Array<{ id: Panel; label: string; icon: typeof Store; badge?: number }> = [
    { id: "cart", label: "Vender", icon: Store },
    { id: "orders", label: "Pedidos", icon: ClipboardList, badge: ordersTotal },
    { id: "history", label: "Historial", icon: History },
  ];

  if (shiftQuery.isPending && !shiftQuery.data) {
    return (
      <div className="mx-auto flex min-h-[70vh] w-full max-w-[1700px] flex-col gap-3 px-1">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-9 w-40 rounded-full" />
        </div>
        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(18rem,22rem)]">
          <div className="space-y-3 rounded-2xl border border-border bg-card/60 p-3">
            <Skeleton className="h-10 w-full rounded-xl" />
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-24 rounded-2xl" />
              ))}
            </div>
          </div>
          <div className="hidden space-y-3 rounded-2xl border border-border bg-card/60 p-3 lg:block">
            <Skeleton className="h-8 w-28" />
            <SkeletonLines rows={5} />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (!shift) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-1">
        <div className="rounded-2xl border border-border bg-card/95 p-6 shadow-sm sm:p-8">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="font-display text-3xl font-semibold text-primary">Punto de venta</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Abrí un turno de caja para empezar a vender.
          </p>
          <label className="mt-6 block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Fondo inicial</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">
                $
              </span>
              <input
                className={cn(fieldClass, "pl-7 tabular-nums")}
                inputMode="numeric"
                value={openingFloat}
                onChange={(e) => setOpeningFloat(formatMoneyTyping(e.target.value))}
                placeholder="0,00"
                aria-label="Fondo inicial"
              />
            </div>
          </label>
          <Button
            className="mt-4 h-11 w-full"
            disabled={!canSell || openShiftMutation.isPending}
            onClick={() => openShiftMutation.mutate()}
          >
            {openShiftMutation.isPending ? "Abriendo…" : "Abrir turno de caja"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "mx-auto flex h-full min-h-0 w-full max-w-[1700px] flex-col overflow-hidden",
        panel === "cart" && "pb-24 lg:pb-0",
      )}
    >
      <header className="mb-2 flex shrink-0 flex-col gap-2 sm:mb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-semibold text-primary sm:text-2xl">
            Punto de venta
          </h1>
          <p className="truncate text-xs text-muted-foreground">
            {shift.register.name} · fondo {money(shift.openingFloat)}
          </p>
        </div>
        <div className="grid w-full grid-cols-3 gap-1 rounded-xl border border-border bg-card p-1 shadow-sm sm:w-auto sm:min-w-[18rem]">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = panel === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPanel(tab.id)}
                className={cn(
                  "relative flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition sm:px-3 sm:text-sm",
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                <span>{tab.label}</span>
                {tab.badge != null && tab.badge > 0 && (
                  <span
                    className={cn(
                      "ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold",
                      active
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : "bg-accent text-accent-foreground",
                    )}
                  >
                    {tab.badge > 99 ? "99+" : tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {panel === "orders" || panel === "history" ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          {renderSales({
            sales: panel === "orders" ? openOrders : historySales,
            mode: panel === "orders" ? "orders" : "history",
            loading: (() => {
              const q = panel === "orders" ? ordersQuery : historyQuery;
              return q.isPending && !q.data;
            })(),
            emptyText: !shiftId
              ? "Abrí un turno de caja para ver los datos de esta sesión."
              : panel === "orders"
                ? "No hay pedidos activos en este turno."
                : "Todavía no hay ventas en este turno.",
            page: panel === "orders" ? ordersPage : historyPage,
            totalPages: panel === "orders" ? ordersTotalPages : historyTotalPages,
            total: panel === "orders" ? ordersTotal : historyTotal,
            onPageChange: panel === "orders" ? setOrdersPage : setHistoryPage,
          })}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 gap-3 overflow-hidden lg:grid-cols-2">
          <section className="flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden">
            <div className="shrink-0 space-y-2 rounded-2xl border border-border bg-card p-2.5 shadow-sm sm:p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchRef}
                  className={cn(fieldCompactClass, "h-10 pl-9 pr-3")}
                  placeholder="Buscar producto o escanear código…"
                  value={query}
                  onChange={(e) => {
                    pendingScanRef.current = null;
                    setQuery(e.target.value);
                  }}
                  onKeyDown={handleSearchKeyDown}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {showQuickSandwiches
                    ? "Opciones rápidas · Sándwiches"
                    : `Resultados · “${searchTerm}”`}
                </p>
                {!showQuickSandwiches && (
                  <button
                    type="button"
                    className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                    onClick={() => {
                      setQuery("");
                      searchRef.current?.focus();
                    }}
                  >
                    Ver sándwiches
                  </button>
                )}
              </div>
              {!showQuickSandwiches && (
                <div className="flex gap-2 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <select
                    className={cn(fieldCompactClass, "min-w-[9rem] shrink-0")}
                    value={brandId}
                    onChange={(e) => {
                      setBrandId(e.target.value);
                      setCategoryId("");
                    }}
                  >
                    <option value="">Todas las marcas</option>
                    {(brandsQuery.data?.data ?? []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className={cn(fieldCompactClass, "min-w-[9rem] shrink-0")}
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                  >
                    <option value="">Todas las categorías</option>
                    {(categoriesQuery.data?.data ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">
              {catalogQuery.isPending && !catalogQuery.data ? (
                showQuickSandwiches ? (
                  <div className="grid grid-cols-2 gap-2 sm:gap-2.5 md:grid-cols-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <Skeleton key={i} className="h-24 rounded-2xl" />
                    ))}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <Skeleton key={i} className="h-14 rounded-xl" />
                    ))}
                  </div>
                )
              ) : catalog.length === 0 ? (
                <div className="rounded-2xl border border-border bg-card px-4 py-8 text-center shadow-sm sm:px-6">
                  {showQuickSandwiches ? (
                    <div className="mx-auto max-w-sm space-y-3">
                      <p className="font-medium text-primary">Todavía no hay sándwiches</p>
                      <p className="text-sm text-muted-foreground">
                        Creá recetas en Stock → Sándwiches para usarlas como opciones rápidas, o
                        buscá otro producto arriba.
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
                        <Button asChild>
                          <Link to="/stock/sandwiches">Ir a sándwiches</Link>
                        </Button>
                        <Button variant="outline" onClick={() => searchRef.current?.focus()}>
                          Buscar producto
                        </Button>
                      </div>
                    </div>
                  ) : catalogQuery.isPlaceholderData ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      Buscando…
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Sin resultados. Probá otra búsqueda o{" "}
                      <button
                        type="button"
                        className="font-medium text-primary underline-offset-2 hover:underline"
                        onClick={() => {
                          setQuery("");
                          searchRef.current?.focus();
                        }}
                      >
                        volvé a los sándwiches
                      </button>
                      .
                    </p>
                  )}
                </div>
              ) : showQuickSandwiches ? (
                <div
                  className={cn(
                    "grid grid-cols-2 gap-2 sm:gap-2.5 md:grid-cols-3",
                    catalogQuery.isFetching && "opacity-70 transition-opacity",
                  )}
                >
                  {catalog.map((product) => renderSandwichCard(product))}
                </div>
              ) : (
                <div
                  className={cn(
                    "space-y-3",
                    catalogQuery.isFetching && "opacity-70 transition-opacity",
                  )}
                >
                  {(() => {
                    const sandwiches = catalog.filter((p) => p.isSandwich);
                    const products = catalog.filter((p) => !p.isSandwich);
                    return (
                      <>
                        {sandwiches.length > 0 && (
                          <div className="space-y-2">
                            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                              Sándwiches
                            </p>
                            <div className="grid grid-cols-2 gap-2 sm:gap-2.5 md:grid-cols-3">
                              {sandwiches.map((product) => renderSandwichCard(product))}
                            </div>
                          </div>
                        )}
                        {products.length > 0 && (
                          <div className="space-y-2">
                            {sandwiches.length > 0 && (
                              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                Productos
                              </p>
                            )}
                            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                              {products.map((product) => (
                                <li key={product.id}>
                                  <button
                                    type="button"
                                    onClick={() => addProduct(product)}
                                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-muted"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-sm font-medium text-foreground">
                                        {product.name}
                                      </p>
                                      <p className="truncate text-[11px] text-muted-foreground">
                                        {product.brand.code}
                                        {product.category?.name
                                          ? ` · ${product.category.name}`
                                          : ""}
                                        {product.sku ? ` · ${product.sku}` : ""}
                                        {" · "}
                                        {stockLabel(product)}
                                      </p>
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <p className="font-display text-sm text-primary tabular-nums">
                                        {money(product.salePrice)}
                                        {product.dualMode ? (
                                          <span className="ml-1 font-sans text-[10px] font-normal text-muted-foreground">
                                            /kg
                                          </span>
                                        ) : null}
                                      </p>
                                      {product.dualMode && product.unitSalePrice != null && (
                                        <p className="text-[10px] text-muted-foreground tabular-nums">
                                          {money(product.unitSalePrice)}/u
                                        </p>
                                      )}
                                    </div>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          </section>

          <aside className="hidden min-h-0 min-w-0 lg:flex lg:flex-col">
            <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <ShoppingCart className="h-4 w-4 shrink-0 text-primary" />
                  <h2 className="font-display text-base text-primary">Carrito</h2>
                  {cart.length > 0 && (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary tabular-nums">
                      {cart.length}
                    </span>
                  )}
                </div>
                {renderSaleKindToggle(true)}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-1.5">
                {renderCartLines()}
              </div>
              <div className="max-h-[58%] shrink-0 overflow-y-auto overscroll-contain border-t border-border bg-card p-2.5">
                {renderCheckoutForm({ compact: true })}
              </div>
            </div>
          </aside>
        </div>
      )}

      {panel === "cart" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden">
          <Button
            className="h-12 w-full justify-between px-4 text-base shadow-md"
            onClick={() => setMobileCartOpen(true)}
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              Carrito
              {cart.length > 0 && (
                <span className="rounded-full bg-primary-foreground/20 px-2 py-0.5 text-xs tabular-nums">
                  {Math.round(cartCount)}
                </span>
              )}
            </span>
            <span className="font-display tabular-nums">{money(total)}</span>
          </Button>
        </div>
      )}

      <Modal
        open={mobileCartOpen}
        onClose={() => setMobileCartOpen(false)}
        title="Carrito"
        headerExtra={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {cart.length} ítem{cart.length === 1 ? "" : "s"} · {money(total)}
            </p>
            {renderSaleKindToggle(true)}
          </div>
        }
        size="lg"
        footer={
          <Button
            className="h-11 w-full"
            disabled={!canSell || saleMutation.isPending || cart.length === 0}
            onClick={confirmSale}
          >
            {saleKind === "ORDER"
              ? saleMutation.isPending
                ? "Guardando…"
                : `Confirmar pedido · ${money(total)}`
              : saleMutation.isPending
                ? "Cobrando…"
                : `Cobrar · ${money(total)}`}
          </Button>
        }
      >
        <div className="space-y-4">
          {renderCartLines()}
          {renderCheckoutForm({ showConfirm: false })}
        </div>
      </Modal>

      <Modal
        open={Boolean(editModal)}
        onClose={() => setEditModal(null)}
        title={editModal ? `Editar ${editModal.sale.number}` : "Editar"}
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setEditModal(null)}>
              Cancelar
            </Button>
            <Button
              disabled={
                !editModal ||
                editMutation.isPending ||
                !editModal.customerName.trim() ||
                (editModal.channel === "DELIVERY" && !editModal.address.trim())
              }
              onClick={() => {
                if (!editModal) return;
                editMutation.mutate({
                  id: editModal.sale.id,
                  draft: {
                    customerName: editModal.customerName,
                    phone: editModal.phone,
                    channel: editModal.channel,
                    address: editModal.address,
                    notes: editModal.notes,
                  },
                });
              }}
            >
              {editMutation.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        }
      >
        {editModal && (
          <div className="space-y-3">
            <input
              className={fieldClass}
              value={editModal.customerName}
              onChange={(e) =>
                setEditModal((prev) =>
                  prev ? { ...prev, customerName: e.target.value } : prev,
                )
              }
              placeholder="Cliente"
            />
            <input
              className={fieldClass}
              value={editModal.phone}
              onChange={(e) =>
                setEditModal((prev) => (prev ? { ...prev, phone: e.target.value } : prev))
              }
              placeholder="Teléfono"
            />
            <div className="grid grid-cols-2 gap-2">
              {(["PICKUP", "DELIVERY"] as const).map((c) => (
                <Button
                  key={c}
                  size="sm"
                  variant={editModal.channel === c ? "default" : "outline"}
                  onClick={() =>
                    setEditModal((prev) => (prev ? { ...prev, channel: c } : prev))
                  }
                >
                  {SALE_CHANNEL_LABELS[c]}
                </Button>
              ))}
            </div>
            {editModal.channel === "DELIVERY" && (
              <input
                className={fieldClass}
                value={editModal.address}
                onChange={(e) =>
                  setEditModal((prev) =>
                    prev ? { ...prev, address: e.target.value } : prev,
                  )
                }
                placeholder="Dirección"
              />
            )}
            <input
              className={fieldClass}
              value={editModal.notes}
              onChange={(e) =>
                setEditModal((prev) => (prev ? { ...prev, notes: e.target.value } : prev))
              }
              placeholder="Notas"
            />
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(payModal)}
        onClose={() => setPayModal(null)}
        title={payModal ? `Cobrar ${payModal.sale.number}` : "Cobrar"}
        description={
          payModal
            ? `Total ${money(payModal.sale.total)} · saldo ${money(payModal.sale.balanceDue ?? 0)}`
            : undefined
        }
        size="lg"
        footer={
          <div className="flex flex-col gap-2">
            {payModal &&
              (() => {
                const balance = payModal.sale.balanceDue ?? 0;
                const paying = roundMoney(
                  payModal.rows.reduce((sum, row) => sum + parseMoneyInput(row.amount), 0),
                );
                const left = roundMoney(Math.max(0, balance - paying));
                return (
                  <p className="text-xs text-muted-foreground">
                    Cobrás ahora {money(paying)}
                    {left > 0.001
                      ? ` · queda saldo ${money(left)}`
                      : paying > 0
                        ? " · queda saldado"
                        : ""}
                  </p>
                );
              })()}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setPayModal(null)}>
                Cancelar
              </Button>
              <Button disabled={payMutation.isPending} onClick={submitPayModal}>
                {payMutation.isPending ? "Cobrando…" : "Registrar cobro"}
              </Button>
            </div>
          </div>
        }
      >
        {payModal && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                Podés combinar medios o cobrar solo una parte.
              </p>
              <button
                type="button"
                className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline"
                onClick={() => {
                  const balance = payModal.sale.balanceDue ?? 0;
                  const paying = payModal.rows.reduce(
                    (sum, row) => sum + parseMoneyInput(row.amount),
                    0,
                  );
                  const remaining = Math.max(0, roundMoney(balance - paying));
                  const m = methods[0];
                  setPayModal((prev) =>
                    prev
                      ? {
                          ...prev,
                          rows: [
                            ...prev.rows,
                            emptyPayDraft(
                              m?.code ?? "CASH",
                              remaining > 0 ? moneyInputValue(remaining) : "",
                            ),
                          ],
                        }
                      : prev,
                  );
                }}
              >
                + medio
              </button>
            </div>

            {payModal.rows.map((pay, index) => {
              const method = methods.find((m) => m.code === pay.code);
              const payAmount = parseMoneyInput(pay.amount);
              const customerTotal =
                pay.code === "CREDIT"
                  ? creditCustomerTotal(payAmount, pay.cardInterestPct)
                  : null;
              return (
                <div
                  key={index}
                  className="space-y-1.5 rounded-xl border border-border bg-muted/15 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Medio {index + 1}
                    </span>
                    <button
                      type="button"
                      aria-label="Quitar medio"
                      className="rounded-md p-1 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                      disabled={payModal.rows.length <= 1}
                      onClick={() =>
                        setPayModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                rows: prev.rows.filter((_, i) => i !== index),
                              }
                            : prev,
                        )
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div
                    className={cn(
                      "grid gap-2",
                      method?.isCash ? "sm:grid-cols-3" : "sm:grid-cols-2",
                    )}
                  >
                    <select
                      className={fieldClass}
                      value={pay.code}
                      aria-label="Medio de pago"
                      onChange={(e) => {
                        const code = e.target.value;
                        setPayModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                rows: prev.rows.map((row, i) =>
                                  i === index
                                    ? {
                                        ...row,
                                        code,
                                        confirmed: true,
                                        cardInterestPct:
                                          code === "CREDIT" ? row.cardInterestPct : "",
                                      }
                                    : row,
                                ),
                              }
                            : prev,
                        );
                      }}
                    >
                      {methods.map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                    <input
                      autoFocus={index === 0}
                      inputMode="numeric"
                      className={cn(fieldClass, "font-semibold tabular-nums")}
                      value={pay.amount}
                      onChange={(e) =>
                        setPayModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                rows: prev.rows.map((row, i) =>
                                  i === index
                                    ? {
                                        ...row,
                                        amount: formatMoneyTyping(e.target.value),
                                      }
                                    : row,
                                ),
                              }
                            : prev,
                        )
                      }
                      placeholder="Monto"
                      aria-label="Monto"
                    />
                    {method?.isCash && (
                      <input
                        inputMode="numeric"
                        className={cn(fieldClass, "tabular-nums")}
                        value={pay.tendered}
                        onChange={(e) =>
                          setPayModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  rows: prev.rows.map((row, i) =>
                                    i === index
                                      ? {
                                          ...row,
                                          tendered: formatMoneyTyping(e.target.value),
                                        }
                                      : row,
                                  ),
                                }
                              : prev,
                          )
                        }
                        placeholder="Efectivo recibido"
                        aria-label="Efectivo recibido"
                      />
                    )}
                  </div>
                  {pay.code === "CREDIT" && (
                    <div className="rounded-lg border border-accent/25 bg-accent/10 px-2.5 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex min-w-[8rem] flex-1 items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="shrink-0">Interés %</span>
                          <input
                            className={cn(fieldClass, "h-9 max-w-[6rem] tabular-nums")}
                            inputMode="decimal"
                            value={pay.cardInterestPct}
                            onChange={(e) =>
                              setPayModal((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      rows: prev.rows.map((row, i) =>
                                        i === index
                                          ? {
                                              ...row,
                                              cardInterestPct: formatQtyTyping(
                                                e.target.value,
                                                true,
                                                2,
                                              ),
                                            }
                                          : row,
                                      ),
                                    }
                                  : prev,
                              )
                            }
                            placeholder="0"
                            aria-label="Interés de tarjeta informativo"
                          />
                        </label>
                        {customerTotal != null ? (
                          <p className="text-xs text-foreground">
                            Al cliente:{" "}
                            <strong className="tabular-nums">{money(customerTotal)}</strong>
                            <span className="text-muted-foreground">
                              {" "}
                              · sistema {money(payAmount)}
                            </span>
                          </p>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Opcional: solo informativo. No cambia el total de la venta.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {payModal.sale.payments.some((p) => p.status !== "VOIDED") && (
              <div className="rounded-xl border border-border bg-card px-3 py-2.5">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Ya cobrado
                </p>
                <ul className="mt-1.5 space-y-1">
                  {payModal.sale.payments
                    .filter((p) => p.status !== "VOIDED")
                    .map((p) => (
                      <li
                        key={p.id}
                        className="flex items-start justify-between gap-2 text-xs text-muted-foreground"
                      >
                        <span className="min-w-0">
                          <span>
                            {p.paymentMethod.name} · {p.status}
                          </span>
                          {p.notes ? (
                            <span className="mt-0.5 block leading-snug">{p.notes}</span>
                          ) : null}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className="tabular-nums">{money(p.amount)}</span>
                          <button
                            type="button"
                            aria-label="Anular cobro"
                            title="Anular y corregir"
                            disabled={payMutation.isPending || voidPaymentMutation.isPending}
                            className="rounded-md p-0.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                            onClick={() => requestVoidPayment(payModal.sale, p.id)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(dualPick)}
        onClose={() => {
          setDualPick(null);
          focusSearchInput();
        }}
        title={dualPick?.name ?? "Elegir modo"}
        description={
          dualPick
            ? `${dualPick.intactUnits} unidades · ${dualPick.openedStock} ${dualPick.baseUnit.symbol} abiertos${
                dualPick.unitWeight != null
                  ? ` · ${dualPick.unitWeight} ${dualPick.baseUnit.symbol}/u`
                  : ""
              }`
            : undefined
        }
        size="md"
      >
        {dualPick && (
          <div className="space-y-2">
            <Button
              className="h-12 w-full"
              disabled={dualPick.intactUnits <= 0}
              onClick={() => {
                addProduct(dualPick, {
                  quantity: 1,
                  saleMode: "UNIT",
                  itemType: "PRODUCT",
                });
                setDualPick(null);
                focusSearchInput();
              }}
            >
              Vender 1 cuarta
              {dualPick.unitSalePrice != null ? ` · ${money(dualPick.unitSalePrice)}` : ""}
            </Button>
            <Button
              className="h-12 w-full"
              variant="outline"
              onClick={() => {
                setWeightProduct(dualPick);
                setWeightQty("");
                setDualPick(null);
              }}
            >
              Vender por peso · {money(dualPick.salePrice)}/kg
            </Button>
            {canOpenUnit && dualPick.intactUnits > 0 && (
              <Button
                className="h-11 w-full"
                variant="ghost"
                disabled={openUnitForSaleMutation.isPending}
                onClick={() => {
                  void (async () => {
                    try {
                      await openUnitForSaleMutation.mutateAsync({
                        productId: dualPick.id,
                        units: 1,
                      });
                      await Promise.all([
                        queryClient.invalidateQueries({ queryKey: ["pos-catalog"] }),
                        queryClient.invalidateQueries({
                          queryKey: ["inventory-balances"],
                        }),
                      ]);
                      const nextOpened = roundQty4(
                        dualPick.openedStock + (dualPick.unitWeight ?? 0),
                      );
                      const updated: PosCatalogItem = {
                        ...dualPick,
                        intactUnits: dualPick.intactUnits - 1,
                        openedStock: nextOpened,
                        stock: roundQty4(
                          nextOpened + (dualPick.intactUnits - 1) * (dualPick.unitWeight ?? 0),
                        ),
                      };
                      setDualPick(updated);
                      toast.success(
                        `Cuarta abierta. Ahora hay ${formatQtyDisplay(nextOpened, true, 3)} ${dualPick.baseUnit.symbol} abiertos.`,
                      );
                    } catch (error) {
                      toast.error(
                        error instanceof ApiClientError
                          ? error.message
                          : "No se pudo abrir la cuarta.",
                      );
                    }
                  })();
                }}
              >
                {openUnitForSaleMutation.isPending
                  ? "Abriendo cuarta…"
                  : "Abrir 1 cuarta (sin vender)"}
              </Button>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(weightProduct)}
        onClose={() => {
          if (openUnitForSaleMutation.isPending) return;
          setWeightProduct(null);
          focusSearchInput();
        }}
        title="Cantidad / peso"
        description={
          weightProduct
            ? `${weightProduct.name} · ${weightProduct.baseUnit.symbol}${
                weightProduct.dualMode
                  ? ` · abierto ${formatQtyDisplay(weightProduct.openedStock, true, 3)} · ${weightProduct.intactUnits} cuarta${weightProduct.intactUnits === 1 ? "" : "s"}`
                  : ""
              }`
            : undefined
        }
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              disabled={openUnitForSaleMutation.isPending}
              onClick={() => {
                setWeightProduct(null);
                focusSearchInput();
              }}
            >
              Cancelar
            </Button>
            <Button
              disabled={openUnitForSaleMutation.isPending}
              onClick={() => {
                if (!weightProduct) return;
                const qty = parseQtyInput(weightQty);
                if (qty > 0) {
                  addProduct(weightProduct, {
                    quantity: qty,
                    itemType: "PRODUCT",
                    saleMode: weightProduct.dualMode ? "WEIGHT" : undefined,
                  });
                  // Si hace falta abrir cuarta, addProduct cierra este modal y abre el de confirmación.
                  if (
                    !weightProduct.dualMode ||
                    dualWeightOpenPlan(weightProduct, qty, cart).status === "ok"
                  ) {
                    setWeightProduct(null);
                    focusSearchInput();
                  }
                }
              }}
            >
              Agregar
            </Button>
          </div>
        }
      >
        {weightProduct && (
          <div className="space-y-2">
            <input
              autoFocus
              className={fieldClass}
              inputMode="decimal"
              value={weightQty}
              onChange={(e) => {
                const isKg = (weightProduct.baseUnit.symbol ?? "").toLowerCase() === "kg";
                setWeightQty(formatQtyTyping(e.target.value, true, isKg ? 3 : 4));
              }}
              placeholder={`Ej. 0,300 ${weightProduct.baseUnit.symbol}`}
            />
            <p className="text-xs text-muted-foreground">
              Usá coma para decimales. Ejemplo: 0,300 {weightProduct.baseUnit.symbol} = 300 g.
            </p>
            {(() => {
              if (!weightProduct.dualMode) return null;
              const qty = parseQtyInput(weightQty);
              if (!(qty > 0)) return null;
              const plan = dualWeightOpenPlan(weightProduct, qty, cart);
              const reserved = cartWeightReserved(cart, weightProduct.id);
              if (plan.status === "ok") {
                return reserved > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    En el carrito ya hay {formatQtyDisplay(reserved, true, 3)}{" "}
                    {weightProduct.baseUnit.symbol} de este producto.
                  </p>
                ) : null;
              }
              if (plan.status === "need_open") {
                return (
                  <div className="rounded-xl border border-accent/30 bg-accent/10 px-3 py-2.5 text-sm">
                    <p>
                      Abiertos disponibles:{" "}
                      <strong>
                        {formatQtyDisplay(plan.available, true, 3)}{" "}
                        {weightProduct.baseUnit.symbol}
                      </strong>
                      . Para agregar{" "}
                      <strong>
                        {formatQtyDisplay(qty, true, 3)} {weightProduct.baseUnit.symbol}
                      </strong>{" "}
                      hay que abrir{" "}
                      <strong>
                        {plan.units} cuarta{plan.units === 1 ? "" : "s"}
                      </strong>
                      .
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Al confirmar, el sistema pedirá abrir la cuarta y después agregará al
                      carrito.
                    </p>
                  </div>
                );
              }
              return (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                  No alcanza el stock: abiertos{" "}
                  {formatQtyDisplay(plan.available, true, 3)}{" "}
                  {weightProduct.baseUnit.symbol} y {weightProduct.intactUnits} cuarta
                  {weightProduct.intactUnits === 1 ? "" : "s"}. Hacen falta {plan.units}.
                </div>
              );
            })()}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(openUnitPrompt)}
        onClose={() => {
          if (openUnitForSaleMutation.isPending) return;
          setOpenUnitPrompt(null);
          focusSearchInput();
        }}
        title="Abrir cuarta para vender"
        description={
          openUnitPrompt
            ? `${openUnitPrompt.product.name} · ${formatQtyDisplay(openUnitPrompt.unitWeight, true, 3)} ${openUnitPrompt.product.baseUnit.symbol} por cuarta`
            : undefined
        }
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              disabled={openUnitForSaleMutation.isPending}
              onClick={() => {
                setOpenUnitPrompt(null);
                focusSearchInput();
              }}
            >
              Cancelar
            </Button>
            <Button
              disabled={openUnitForSaleMutation.isPending}
              onClick={() => void confirmOpenUnitForSale()}
            >
              {openUnitForSaleMutation.isPending
                ? "Abriendo…"
                : openUnitPrompt && openUnitPrompt.units > 1
                  ? `Abrir ${openUnitPrompt.units} cuartas y agregar`
                  : "Abrir cuarta y agregar"}
            </Button>
          </div>
        }
      >
        {openUnitPrompt && (
          <div className="space-y-3 text-sm">
            <p>
              Hay{" "}
              <strong>
                {formatQtyDisplay(openUnitPrompt.available, true, 3)}{" "}
                {openUnitPrompt.product.baseUnit.symbol}
              </strong>{" "}
              abiertos disponibles
              {cartWeightReserved(cart, openUnitPrompt.product.id) > 0
                ? " (descontando lo ya cargado en el carrito)"
                : ""}
              , y querés agregar{" "}
              <strong>
                {formatQtyDisplay(openUnitPrompt.quantity, true, 3)}{" "}
                {openUnitPrompt.product.baseUnit.symbol}
              </strong>
              .
            </p>
            <div className="rounded-xl border border-border bg-muted/40 px-3 py-2.5">
              <p className="text-muted-foreground">Al confirmar se va a</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                <li>
                  Abrir{" "}
                  <strong>
                    {openUnitPrompt.units} cuarta
                    {openUnitPrompt.units === 1 ? "" : "s"}
                  </strong>{" "}
                  (+
                  {formatQtyDisplay(
                    openUnitPrompt.units * openUnitPrompt.unitWeight,
                    true,
                    3,
                  )}{" "}
                  {openUnitPrompt.product.baseUnit.symbol})
                </li>
                <li>
                  Agregar al carrito{" "}
                  <strong>
                    {formatQtyDisplay(openUnitPrompt.quantity, true, 3)}{" "}
                    {openUnitPrompt.product.baseUnit.symbol}
                  </strong>
                </li>
              </ul>
            </div>
            <p className="text-xs text-muted-foreground">
              Con eso alcanza para agregar{" "}
              {formatQtyDisplay(openUnitPrompt.quantity, true, 3)}{" "}
              {openUnitPrompt.product.baseUnit.symbol} al carrito.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(customizeTarget)}
        onClose={closeCustomize}
        title={customizeTarget?.product.name ?? "Personalizar sándwich"}
        description={
          customizeTarget && customizeTarget.quantity > 1
            ? `Hay ${customizeTarget.quantity} iguales: se personaliza solo 1; el resto queda como está.`
            : "Tocá un ingrediente para sumar extra solo en esta venta."
        }
        size="lg"
        footer={
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-muted-foreground">Total del sándwich</span>
              <span className="font-display text-lg font-semibold text-primary tabular-nums">
                {money(
                  sandwichPriceWithExtras(
                    customizeTarget?.product ??
                      ({
                        salePrice: 0,
                        sandwichRecipe: { finalPrice: 0 },
                      } as PosCatalogItem),
                    draftExtrasAsCart(customizeExtras),
                  ),
                )}
              </span>
            </div>
            {draftExtrasCharge(customizeExtras) > 0 && (
              <p className="text-xs text-muted-foreground">
                Base {money(customizeTarget?.product.sandwichRecipe?.finalPrice ?? 0)}
                {" + "}
                extras {money(draftExtrasCharge(customizeExtras))}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" onClick={closeCustomize}>
                Cancelar
              </Button>
              <Button type="button" onClick={applyCustomize}>
                {customizeTarget?.lineKey ? "Aplicar" : "Agregar"}
              </Button>
            </div>
          </div>
        }
      >
        {customizeTarget && (
          <div className="space-y-4">
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Ingredientes
                </h3>
                <span className="text-[11px] text-muted-foreground">
                  Base {money(customizeTarget.product.sandwichRecipe?.finalPrice ?? 0)}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(customizeTarget.product.sandwichRecipe?.ingredients ?? []).map((ing) => {
                  const active = customizeExtras.some((e) => e.ingredientId === ing.ingredientId);
                  return (
                    <button
                      key={ing.ingredientId}
                      type="button"
                      className={cn(
                        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-2 text-left text-sm transition active:scale-[0.98]",
                        active
                          ? "border-accent bg-accent/15 text-primary"
                          : "border-border bg-card hover:border-accent/50 hover:bg-accent/5",
                      )}
                      onClick={() => {
                        if (active) {
                          setFocusExtraId(ing.ingredientId);
                          return;
                        }
                        addCustomizeIngredient({
                          ingredientId: ing.ingredientId,
                          name: ing.name,
                          salePrice: ing.salePrice,
                          unitLabel: ing.unitLabel,
                          allowsDecimal: ing.allowsDecimal,
                        });
                      }}
                    >
                      <span className="truncate font-medium">{ing.name}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {formatQtyDisplay(ing.quantity, ing.allowsDecimal, 3)} {ing.unitLabel}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                          active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                        )}
                      >
                        {active ? "Editar" : "+ Extra"}
                      </span>
                    </button>
                  );
                })}
                {(customizeTarget.product.sandwichRecipe?.ingredients?.length ?? 0) === 0 && (
                  <p className="text-sm text-muted-foreground">
                    Esta receta no tiene ingredientes cargados.
                  </p>
                )}
              </div>
            </section>

            <section className="space-y-2">
              <button
                type="button"
                className={cn(
                  "flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-sm transition",
                  otherExtrasOpen
                    ? "border-accent bg-accent/10 text-primary"
                    : "border-border bg-card hover:border-accent/40",
                )}
                onClick={() => setOtherExtrasOpen((v) => !v)}
              >
                <span className="font-medium">Otro agregado</span>
                <span className="text-xs text-muted-foreground">
                  {otherExtrasOpen ? "Cerrar" : "Buscar producto"}
                </span>
              </button>
              {otherExtrasOpen && (
                <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      autoFocus
                      className={cn(fieldCompactClass, "h-10 pl-8")}
                      placeholder="Buscar producto…"
                      value={otherExtrasQuery}
                      onChange={(e) => setOtherExtrasQuery(e.target.value)}
                    />
                  </div>
                  <div className="max-h-40 space-y-1 overflow-y-auto overscroll-contain">
                    {(extrasCatalogQuery.data?.data ?? [])
                      .filter(
                        (p) =>
                          !p.isSandwich &&
                          !customizeExtras.some((e) => e.ingredientId === p.id) &&
                          (otherExtrasQuery.trim().length === 0 ||
                            p.name.toLowerCase().includes(otherExtrasQuery.trim().toLowerCase())),
                      )
                      .slice(0, 40)
                      .map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-card active:bg-accent/10"
                          onClick={() =>
                            addCustomizeIngredient({
                              ingredientId: p.id,
                              name: p.name,
                              salePrice: p.salePrice,
                              unitLabel: p.baseUnit.symbol,
                              allowsDecimal: p.baseUnit.allowsDecimal,
                            })
                          }
                        >
                          <span className="min-w-0 truncate font-medium">{p.name}</span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {money(p.salePrice)}/{p.baseUnit.symbol}
                          </span>
                        </button>
                      ))}
                    {extrasCatalogQuery.isPending && !extrasCatalogQuery.data && (
                      <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                        Cargando productos…
                      </p>
                    )}
                    {!extrasCatalogQuery.isPending &&
                      (extrasCatalogQuery.data?.data ?? []).filter(
                        (p) =>
                          !p.isSandwich &&
                          !customizeExtras.some((e) => e.ingredientId === p.id) &&
                          (otherExtrasQuery.trim().length === 0 ||
                            p.name.toLowerCase().includes(otherExtrasQuery.trim().toLowerCase())),
                      ).length === 0 && (
                        <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                          Sin resultados.
                        </p>
                      )}
                  </div>
                </div>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Extras de esta venta
              </h3>
              {customizeExtras.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-5 text-center text-sm text-muted-foreground">
                  Tocá un ingrediente arriba para indicar cuánto sumás.
                </p>
              ) : (
                <div className="space-y-2">
                  {customizeExtras.map((extra) => {
                    const qty = parseQtyInput(extra.qtyText);
                    const unitPrice = parseMoneyInput(extra.unitPriceText);
                    const line = qty > 0 ? roundMoney(qty * unitPrice) : 0;
                    const presets = extra.allowsDecimal
                      ? DECIMAL_QTY_PRESETS
                      : INTEGER_QTY_PRESETS;
                    return (
                      <div
                        key={extra.ingredientId}
                        className="space-y-2.5 rounded-xl border border-border bg-card p-3 shadow-sm"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">{extra.name}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {money(unitPrice)} / {extra.unitLabel}
                              {line > 0 ? ` · cargo ${money(line)}` : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            aria-label={`Quitar ${extra.name}`}
                            className="rounded-md p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                            onClick={() =>
                              setCustomizeExtras((prev) =>
                                prev.filter((row) => row.ingredientId !== extra.ingredientId),
                              )
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs text-muted-foreground">
                            Cantidad ({extra.unitLabel})
                          </label>
                          <input
                            ref={(el) => {
                              extraQtyRefs.current[extra.ingredientId] = el;
                            }}
                            className={cn(
                              fieldClass,
                              "h-11 text-center text-base font-semibold tabular-nums",
                            )}
                            inputMode={extra.allowsDecimal ? "decimal" : "numeric"}
                            value={extra.qtyText}
                            onChange={(e) =>
                              setExtraQty(
                                extra.ingredientId,
                                formatQtyTyping(
                                  e.target.value,
                                  extra.allowsDecimal,
                                  extra.allowsDecimal ? 3 : 0,
                                ),
                              )
                            }
                            placeholder={extra.allowsDecimal ? "0,200" : "1"}
                          />
                          <div className="grid grid-cols-4 gap-1.5">
                            {presets.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                className={cn(
                                  "rounded-lg border px-1 py-2 text-xs font-semibold tabular-nums transition active:scale-[0.98]",
                                  extra.qtyText === preset
                                    ? "border-accent bg-accent/15 text-primary"
                                    : "border-border bg-background hover:border-accent/40",
                                )}
                                onClick={() => setExtraQty(extra.ingredientId, preset)}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className="block space-y-1 text-xs text-muted-foreground">
                          Precio / {extra.unitLabel}
                          <input
                            className={cn(fieldCompactClass, "h-9 text-sm")}
                            inputMode="decimal"
                            value={extra.unitPriceText}
                            onChange={(e) =>
                              setCustomizeExtras((prev) =>
                                prev.map((row) =>
                                  row.ingredientId === extra.ingredientId
                                    ? {
                                        ...row,
                                        unitPriceText: formatMoneyTyping(e.target.value),
                                      }
                                    : row,
                                ),
                              )
                            }
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </Modal>

      {renderSaleDetailModal()}
    </div>
  );
}
