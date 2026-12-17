import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ProductFormModal } from "@/components/catalog/ProductFormModal";
import { EntitySearchField } from "@/components/purchases/EntitySearchField";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SkeletonLines } from "@/components/ui/skeleton";
import {
  formatMoneyTyping,
  formatQtyDisplay,
  formatQtyTyping,
  parseMoneyInput,
  parseQtyInput,
} from "@/lib/input-format";
import { cn } from "@/lib/utils";
import { ApiClientError } from "@/services/api";
import { getProducts, type ProductDto } from "@/services/catalog";
import {
  createPurchase,
  createSupplier,
  getSuppliers,
} from "@/services/purchases";
import { toast } from "@/stores/toast-store";

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

const fieldCompactClass =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

type QtyMode = "base" | "units";

type LineDraft = {
  key: string;
  productId: string;
  quantity: string;
  unitCost: string;
  qtyMode: QtyMode;
  updatePrices: boolean;
  salePrice: string;
  unitSalePrice: string;
  expiresAt: string;
};

function money(n: number) {
  return n.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function moneyForm(n: number) {
  return n.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function nearlySameMoney(a: number, b: number) {
  return Math.abs(a - b) < 0.009;
}

function newLineKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function productAllowsDecimal(product: ProductDto | undefined) {
  if (!product) return true;
  if (product.dualMode) return true;
  const code = product.baseUnit.code.toUpperCase();
  return code !== "UNIT" && code !== "U" && code !== "UN";
}

function qtyMaxDecimals(product: ProductDto | undefined) {
  if (!product) return 4;
  if (product.dualMode) return 3;
  return (product.baseUnit.symbol ?? "").toLowerCase() === "kg" ? 3 : 4;
}

function resolveLineQty(line: LineDraft, product: ProductDto | undefined) {
  const raw = parseQtyInput(line.quantity);
  if (!(raw > 0) || !product) return 0;
  if (product.dualMode && line.qtyMode === "units") {
    const weight = product.unitWeight ?? 0;
    if (!(weight > 0)) return 0;
    return raw * weight;
  }
  return raw;
}

function resolveLineUnitCost(line: LineDraft, product: ProductDto | undefined) {
  const cost = parseMoneyInput(line.unitCost);
  if (!product?.dualMode || line.qtyMode === "base") return cost;
  const weight = product.unitWeight ?? 0;
  if (!(weight > 0)) return cost;
  return cost / weight;
}

function buildLineFromProduct(product: ProductDto): LineDraft {
  const dual = Boolean(product.dualMode);
  const qtyMode: QtyMode = dual ? "units" : "base";
  let unitCost = "";
  if (product.costPrice != null) {
    unitCost =
      dual && product.unitWeight
        ? moneyForm(product.costPrice * product.unitWeight)
        : moneyForm(product.costPrice);
  }
  return {
    key: newLineKey(),
    productId: product.id,
    quantity: "1",
    unitCost,
    qtyMode,
    updatePrices: false,
    salePrice: moneyForm(product.salePrice),
    unitSalePrice:
      dual && product.unitSalePrice != null ? moneyForm(product.unitSalePrice) : "",
    expiresAt: "",
  };
}

function salePricesDiffer(line: LineDraft, product: ProductDto) {
  const sale = parseMoneyInput(line.salePrice);
  if (!nearlySameMoney(sale, product.salePrice)) return true;
  if (product.dualMode) {
    const unitSale = parseMoneyInput(line.unitSalePrice);
    const original = product.unitSalePrice ?? 0;
    if (product.unitSalePrice == null && !line.unitSalePrice.trim()) return false;
    if (!nearlySameMoney(unitSale, original)) return true;
  }
  return false;
}

export function PurchaseCreateModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (purchaseId: string) => void;
}) {
  const queryClient = useQueryClient();
  const productSearchRef = useRef<HTMLInputElement>(null);
  const [supplierId, setSupplierId] = useState("");
  const [notes, setNotes] = useState("");
  const [receiveNow, setReceiveNow] = useState(true);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [productCreateOpen, setProductCreateOpen] = useState(false);
  const [productCreateName, setProductCreateName] = useState("");
  const [supplierCreateOpen, setSupplierCreateOpen] = useState(false);
  const [supplierForm, setSupplierForm] = useState({
    name: "",
    phone: "",
    document: "",
    notes: "",
  });
  const [extraProducts, setExtraProducts] = useState<ProductDto[]>([]);
  const [extraSuppliers, setExtraSuppliers] = useState<
    Array<{ id: string; code: string; name: string; phone: string | null }>
  >([]);

  const suppliersQuery = useQuery({
    queryKey: ["suppliers-options"],
    queryFn: () => getSuppliers({ status: "active", limit: 200, page: 1 }),
    enabled: open,
  });

  const productsQuery = useQuery({
    queryKey: ["products-for-purchases"],
    queryFn: () => getProducts({ status: "active", page: 1, limit: 500 }),
    enabled: open,
  });

  const suppliers = useMemo(() => {
    const base = suppliersQuery.data?.data ?? [];
    const map = new Map(base.map((s) => [s.id, s]));
    for (const s of extraSuppliers) {
      if (!map.has(s.id)) {
        map.set(s.id, {
          id: s.id,
          code: s.code,
          name: s.name,
          phone: s.phone,
          email: null,
          document: null,
          notes: null,
          currentBalance: 0,
          isActive: true,
          createdAt: "",
          updatedAt: "",
        });
      }
    }
    return [...map.values()];
  }, [suppliersQuery.data?.data, extraSuppliers]);

  const products = useMemo(() => {
    const base = productsQuery.data?.data ?? [];
    const map = new Map(base.map((p) => [p.id, p]));
    for (const p of extraProducts) map.set(p.id, p);
    return [...map.values()];
  }, [productsQuery.data?.data, extraProducts]);

  const productsById = useMemo(() => {
    const map = new Map<string, ProductDto>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  useEffect(() => {
    if (!open) return;
    setSupplierId("");
    setNotes("");
    setReceiveNow(true);
    setLines([]);
    setProductCreateOpen(false);
    setSupplierCreateOpen(false);
    setExtraProducts([]);
    setExtraSuppliers([]);
    createMutation.reset();
    window.setTimeout(() => productSearchRef.current?.focus(), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const supplierOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        id: s.id,
        title: s.name,
        subtitle: `${s.code}${s.phone ? ` · ${s.phone}` : ""}`,
        keywords: `${s.document ?? ""} ${s.email ?? ""}`,
      })),
    [suppliers],
  );

  const productOptions = useMemo(
    () =>
      products.map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: p.dualMode
          ? `${p.brand.name} · dual · costo $${money(p.costPrice ?? 0)}/kg · venta $${money(p.salePrice)}/kg`
          : `${p.brand.name} · ${p.baseUnit.symbol} · costo $${money(p.costPrice ?? 0)} · venta $${money(p.salePrice)}`,
        keywords: `${p.sku ?? ""} ${p.barcode ?? ""} ${p.brand.code}`,
      })),
    [products],
  );

  const totalPreview = useMemo(() => {
    return lines.reduce((sum, line) => {
      const product = productsById.get(line.productId);
      const qty = resolveLineQty(line, product);
      const unitCost = resolveLineUnitCost(line, product);
      if (!line.productId || qty <= 0) return sum;
      return sum + qty * unitCost;
    }, 0);
  }, [lines, productsById]);

  const createMutation = useMutation({
    mutationFn: createPurchase,
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["purchases"] }),
        queryClient.invalidateQueries({ queryKey: ["suppliers"] }),
        queryClient.invalidateQueries({ queryKey: ["supplier"] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-balances"] }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["products-for-purchases"] }),
        queryClient.invalidateQueries({ queryKey: ["cash-shift"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-catalog"] }),
      ]);
      toast.success(
        res.data.status === "RECEIVED" ? "Compra recibida" : "Compra creada",
      );
      onCreated(res.data.id);
      onClose();
    },
    onError: (error) =>
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : "No se pudo crear la compra",
      ),
  });

  const createSupplierMutation = useMutation({
    mutationFn: createSupplier,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["suppliers-options"] });
      await queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      setExtraSuppliers((prev) => [
        ...prev,
        {
          id: res.data.id,
          code: res.data.code,
          name: res.data.name,
          phone: res.data.phone,
        },
      ]);
      setSupplierId(res.data.id);
      setSupplierCreateOpen(false);
      setSupplierForm({ name: "", phone: "", document: "", notes: "" });
      toast.success("Proveedor creado");
    },
    onError: (error) =>
      toast.error(
        error instanceof ApiClientError
          ? error.message
          : "No se pudo crear el proveedor",
      ),
  });

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function addProductById(productId: string) {
    const product = productsById.get(productId);
    if (!product) {
      toast.error("Producto no encontrado");
      return;
    }
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === productId);
      if (existing) {
        const nextQty = parseQtyInput(existing.quantity) + 1;
        const allowsDecimal =
          existing.qtyMode === "units" ? false : productAllowsDecimal(product);
        toast.info(
          `Ya estaba en la compra: cantidad → ${formatQtyDisplay(
            nextQty,
            allowsDecimal,
            qtyMaxDecimals(product),
          )}`,
        );
        return prev.map((l) =>
          l.key === existing.key
            ? {
                ...l,
                quantity: formatQtyDisplay(
                  nextQty,
                  allowsDecimal,
                  qtyMaxDecimals(product),
                ),
              }
            : l,
        );
      }
      return [...prev, buildLineFromProduct(product)];
    });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!supplierId) {
      toast.error("Elegí un proveedor");
      return;
    }

    const items = [];
    for (const line of lines) {
      const product = productsById.get(line.productId);
      if (!product) continue;
      const quantity = resolveLineQty(line, product);
      const unitCost = resolveLineUnitCost(line, product);
      if (!(quantity > 0)) {
        toast.error(`Cantidad inválida en ${product.name}`);
        return;
      }
      if (!(unitCost >= 0) || line.unitCost.trim() === "") {
        toast.error(`Indicá el costo en ${product.name}`);
        return;
      }
      if (product.dualMode && line.qtyMode === "units") {
        const units = parseQtyInput(line.quantity);
        if (!Number.isInteger(units)) {
          toast.error(`${product.name}: las unidades intactas deben ser enteras`);
          return;
        }
      }

      const shouldUpdateSale =
        line.updatePrices || salePricesDiffer(line, product);
      if (shouldUpdateSale && line.salePrice.trim() === "") {
        toast.error(`Indicá el precio de venta de ${product.name}`);
        return;
      }
      if (
        shouldUpdateSale &&
        product.dualMode &&
        line.unitSalePrice.trim() === ""
      ) {
        toast.error(`Indicá el precio por cuarta de ${product.name}`);
        return;
      }

      items.push({
        productId: product.id,
        quantity,
        unitCost,
        expiresAt:
          product.trackExpiry && line.expiresAt
            ? new Date(line.expiresAt)
            : null,
        salePrice: shouldUpdateSale ? parseMoneyInput(line.salePrice) : null,
        unitSalePrice:
          shouldUpdateSale && product.dualMode
            ? parseMoneyInput(line.unitSalePrice)
            : null,
      });
    }

    if (items.length === 0) {
      toast.error("Buscá y agregá al menos un producto");
      return;
    }

    createMutation.mutate({
      supplierId,
      notes: notes || null,
      receiveNow,
      items,
    });
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Nueva compra"
        description="Buscá productos, cargá cantidad, costo y venta. Fluido, como en el mostrador."
        size="3xl"
        bodyClassName="space-y-0"
        footer={
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">
                {lines.length} producto{lines.length === 1 ? "" : "s"} · Total{" "}
                <span className="font-display text-base font-semibold tabular-nums text-foreground">
                  ${money(totalPreview)}
                </span>
              </p>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-input"
                  checked={receiveNow}
                  onChange={(e) => setReceiveNow(e.target.checked)}
                />
                Recibir ahora (stock + deuda proveedor)
              </label>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button
                type="submit"
                form="purchase-create-form"
                disabled={createMutation.isPending || lines.length === 0}
              >
                {createMutation.isPending ? "Guardando…" : "Guardar compra"}
              </Button>
            </div>
          </div>
        }
      >
        <form id="purchase-create-form" className="space-y-4" onSubmit={submit}>
          <section className="grid gap-3 rounded-2xl border border-border bg-muted/20 p-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] sm:p-4">
            <EntitySearchField
              label="Proveedor *"
              placeholder="Buscar proveedor por nombre, código…"
              options={supplierOptions}
              valueId={supplierId}
              onSelect={setSupplierId}
              onClear={() => setSupplierId("")}
              onCreateRequest={(q) => {
                setSupplierForm({
                  name: q,
                  phone: "",
                  document: "",
                  notes: "",
                });
                setSupplierCreateOpen(true);
              }}
              createLabel={(q) =>
                q ? `Crear proveedor “${q}”` : "Crear proveedor"
              }
            />
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Notas</span>
              <input
                className={fieldClass}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Remito, observación…"
              />
            </label>
          </section>

          <section className="space-y-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-medium tracking-tight">
                <Search className="h-4 w-4 text-accent" />
                Agregar productos
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Buscá y elegí: se agrega a la compra. Enter elige el primero.
              </p>
            </div>

            {productsQuery.isLoading ? (
              <SkeletonLines rows={2} />
            ) : (
              <EntitySearchField
                variant="picker"
                placeholder="Buscar producto por nombre, SKU o código…"
                options={productOptions}
                onSelect={addProductById}
                inputRef={productSearchRef}
                autoFocus
                onCreateRequest={(q) => {
                  setProductCreateName(q);
                  setProductCreateOpen(true);
                }}
                createLabel={(q) =>
                  q ? `Crear producto “${q}”` : "Crear producto"
                }
              />
            )}

            {lines.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center">
                <p className="text-sm font-medium text-foreground">
                  Todavía no hay productos
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Usá el buscador de arriba para ir armando la compra.
                </p>
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="hidden grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(5.5rem,7rem))_auto] gap-2 border-b border-border bg-muted/30 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground lg:grid">
                  <span>Producto</span>
                  <span>Cantidad</span>
                  <span>Costo</span>
                  <span>Venta</span>
                  <span>Subtotal</span>
                  <span className="sr-only">Quitar</span>
                </div>

                <ul className="divide-y divide-border">
                  {lines.map((line) => {
                    const product = productsById.get(line.productId);
                    if (!product) return null;
                    const dual = Boolean(product.dualMode);
                    const allowsDecimal =
                      line.qtyMode === "units"
                        ? false
                        : productAllowsDecimal(product);
                    const decimals = qtyMaxDecimals(product);
                    const baseQty = resolveLineQty(line, product);
                    const unitCostBase = resolveLineUnitCost(line, product);
                    const lineTotal = baseQty > 0 ? baseQty * unitCostBase : 0;
                    const willUpdateSale =
                      line.updatePrices || salePricesDiffer(line, product);

                    return (
                      <li key={line.key} className="space-y-3 px-3 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {product.name}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {product.brand.name}
                              {dual
                                ? ` · dual · ${formatQtyDisplay(product.unitWeight ?? 0, true, 3)} kg/u`
                                : ` · ${product.baseUnit.symbol}`}
                              {product.costPrice != null
                                ? ` · costo cat. $${money(product.costPrice)}${dual ? "/kg" : ""}`
                                : ""}
                              {` · venta cat. $${money(product.salePrice)}${dual ? "/kg" : ""}`}
                            </p>
                          </div>
                          <button
                            type="button"
                            className="rounded-md p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                            aria-label={`Quitar ${product.name}`}
                            onClick={() =>
                              setLines((prev) =>
                                prev.filter((l) => l.key !== line.key),
                              )
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {dual && (
                          <div className="inline-flex rounded-lg border border-border bg-muted/30 p-0.5">
                            <button
                              type="button"
                              className={cn(
                                "rounded-md px-2.5 py-1 text-xs font-medium transition",
                                line.qtyMode === "units"
                                  ? "bg-card text-foreground shadow-sm"
                                  : "text-muted-foreground hover:text-foreground",
                              )}
                              onClick={() =>
                                updateLine(line.key, {
                                  qtyMode: "units",
                                  quantity: "1",
                                  unitCost:
                                    product.costPrice != null && product.unitWeight
                                      ? moneyForm(
                                          product.costPrice * product.unitWeight,
                                        )
                                      : line.unitCost,
                                })
                              }
                            >
                              Unidades
                            </button>
                            <button
                              type="button"
                              className={cn(
                                "rounded-md px-2.5 py-1 text-xs font-medium transition",
                                line.qtyMode === "base"
                                  ? "bg-card text-foreground shadow-sm"
                                  : "text-muted-foreground hover:text-foreground",
                              )}
                              onClick={() =>
                                updateLine(line.key, {
                                  qtyMode: "base",
                                  quantity: "1",
                                  unitCost:
                                    product.costPrice != null
                                      ? moneyForm(product.costPrice)
                                      : line.unitCost,
                                })
                              }
                            >
                              Kilogramos
                            </button>
                          </div>
                        )}

                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                          <label className="block space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground">
                              {dual && line.qtyMode === "units"
                                ? "Unidades"
                                : `Cantidad (${dual ? "kg" : product.baseUnit.symbol})`}
                            </span>
                            <input
                              className={cn(fieldCompactClass, "tabular-nums")}
                              inputMode={allowsDecimal ? "decimal" : "numeric"}
                              value={line.quantity}
                              onChange={(e) =>
                                updateLine(line.key, {
                                  quantity: formatQtyTyping(
                                    e.target.value,
                                    allowsDecimal,
                                    decimals,
                                  ),
                                })
                              }
                              required
                            />
                          </label>

                          <label className="block space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground">
                              {dual && line.qtyMode === "units"
                                ? "Costo / unidad"
                                : dual
                                  ? "Costo / kg"
                                  : `Costo / ${product.baseUnit.symbol}`}
                            </span>
                            <div className="relative">
                              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                                $
                              </span>
                              <input
                                className={cn(
                                  fieldCompactClass,
                                  "pl-6 tabular-nums",
                                )}
                                inputMode="numeric"
                                value={line.unitCost}
                                onChange={(e) =>
                                  updateLine(line.key, {
                                    unitCost: formatMoneyTyping(e.target.value),
                                  })
                                }
                                required
                              />
                            </div>
                          </label>

                          <label className="block space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground">
                              {dual ? "Venta / kg" : "Precio venta"}
                            </span>
                            <div className="relative">
                              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                                $
                              </span>
                              <input
                                className={cn(
                                  fieldCompactClass,
                                  "pl-6 tabular-nums",
                                )}
                                inputMode="numeric"
                                value={line.salePrice}
                                onChange={(e) =>
                                  updateLine(line.key, {
                                    salePrice: formatMoneyTyping(e.target.value),
                                    updatePrices: true,
                                  })
                                }
                              />
                            </div>
                          </label>

                          {dual ? (
                            <label className="block space-y-1">
                              <span className="text-[11px] font-medium text-muted-foreground">
                                Venta / cuarta
                              </span>
                              <div className="relative">
                                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                                  $
                                </span>
                                <input
                                  className={cn(
                                    fieldCompactClass,
                                    "pl-6 tabular-nums",
                                  )}
                                  inputMode="numeric"
                                  value={line.unitSalePrice}
                                  onChange={(e) =>
                                    updateLine(line.key, {
                                      unitSalePrice: formatMoneyTyping(
                                        e.target.value,
                                      ),
                                      updatePrices: true,
                                    })
                                  }
                                />
                              </div>
                            </label>
                          ) : (
                            <div className="flex flex-col justify-end rounded-lg border border-border bg-muted/25 px-2.5 py-1.5">
                              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                Subtotal
                              </p>
                              <p className="font-display text-base font-semibold tabular-nums">
                                ${money(lineTotal)}
                              </p>
                            </div>
                          )}
                        </div>

                        {dual && (
                          <div className="flex flex-wrap items-end justify-between gap-2">
                            <div className="rounded-lg border border-border bg-muted/25 px-2.5 py-1.5">
                              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                Subtotal
                              </p>
                              <p className="font-display text-base font-semibold tabular-nums">
                                ${money(lineTotal)}
                              </p>
                              {line.qtyMode === "units" && baseQty > 0 && (
                                <p className="text-[11px] text-muted-foreground">
                                  = {formatQtyDisplay(baseQty, true, 3)} kg · $
                                  {money(unitCostBase)}/kg
                                </p>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 rounded border-input"
                              checked={willUpdateSale}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  updateLine(line.key, {
                                    updatePrices: true,
                                    salePrice:
                                      line.salePrice || moneyForm(product.salePrice),
                                    unitSalePrice:
                                      line.unitSalePrice ||
                                      (product.unitSalePrice != null
                                        ? moneyForm(product.unitSalePrice)
                                        : ""),
                                  });
                                  return;
                                }
                                updateLine(line.key, {
                                  updatePrices: false,
                                  salePrice: moneyForm(product.salePrice),
                                  unitSalePrice:
                                    product.dualMode && product.unitSalePrice != null
                                      ? moneyForm(product.unitSalePrice)
                                      : "",
                                });
                              }}
                            />
                            {willUpdateSale
                              ? "Se actualizará el precio de venta en el catálogo"
                              : "Mantener precio de venta actual del catálogo"}
                          </label>

                          {product.trackExpiry && (
                            <label className="inline-flex items-center gap-2 text-xs">
                              <span className="text-muted-foreground">Vto.</span>
                              <input
                                type="date"
                                className={cn(fieldCompactClass, "w-auto")}
                                value={line.expiresAt}
                                onChange={(e) =>
                                  updateLine(line.key, {
                                    expiresAt: e.target.value,
                                  })
                                }
                              />
                            </label>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        </form>
      </Modal>

      <ProductFormModal
        open={productCreateOpen}
        nested
        defaultName={productCreateName}
        onClose={() => {
          setProductCreateOpen(false);
        }}
        onCreated={(product) => {
          setExtraProducts((prev) => [
            ...prev.filter((p) => p.id !== product.id),
            product,
          ]);
          void queryClient.invalidateQueries({
            queryKey: ["products-for-purchases"],
          });
          setLines((prev) => [...prev, buildLineFromProduct(product)]);
          setProductCreateOpen(false);
          window.setTimeout(() => productSearchRef.current?.focus(), 50);
        }}
      />

      <Modal
        open={supplierCreateOpen}
        onClose={() => setSupplierCreateOpen(false)}
        title="Nuevo proveedor"
        nested
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSupplierCreateOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={
                createSupplierMutation.isPending ||
                supplierForm.name.trim().length < 2
              }
              onClick={() =>
                createSupplierMutation.mutate({
                  name: supplierForm.name.trim(),
                  phone: supplierForm.phone || null,
                  document: supplierForm.document || null,
                  notes: supplierForm.notes || null,
                })
              }
            >
              {createSupplierMutation.isPending ? "Guardando…" : "Crear proveedor"}
            </Button>
          </div>
        }
      >
        <div className="grid gap-3">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Nombre *</span>
            <input
              className={fieldClass}
              value={supplierForm.name}
              onChange={(e) =>
                setSupplierForm((f) => ({ ...f, name: e.target.value }))
              }
              autoFocus
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Teléfono</span>
            <input
              className={fieldClass}
              value={supplierForm.phone}
              onChange={(e) =>
                setSupplierForm((f) => ({ ...f, phone: e.target.value }))
              }
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Documento</span>
            <input
              className={fieldClass}
              value={supplierForm.document}
              onChange={(e) =>
                setSupplierForm((f) => ({ ...f, document: e.target.value }))
              }
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Notas</span>
            <input
              className={fieldClass}
              value={supplierForm.notes}
              onChange={(e) =>
                setSupplierForm((f) => ({ ...f, notes: e.target.value }))
              }
            />
          </label>
        </div>
      </Modal>
    </>
  );
}
