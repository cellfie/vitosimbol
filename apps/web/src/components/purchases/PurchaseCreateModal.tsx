import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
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

function newLine(): LineDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    productId: "",
    quantity: "1",
    unitCost: "",
    qtyMode: "base",
    updatePrices: false,
    salePrice: "",
    unitSalePrice: "",
    expiresAt: "",
  };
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
  // Costo ingresado por unidad intacta → costo por kg
  return cost / weight;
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
  const [supplierId, setSupplierId] = useState("");
  const [notes, setNotes] = useState("");
  const [receiveNow, setReceiveNow] = useState(true);
  const [lines, setLines] = useState<LineDraft[]>([newLine()]);
  const [productCreateOpen, setProductCreateOpen] = useState(false);
  const [productCreateName, setProductCreateName] = useState("");
  const [productCreateLineKey, setProductCreateLineKey] = useState<string | null>(
    null,
  );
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
    setLines([newLine()]);
    setProductCreateOpen(false);
    setSupplierCreateOpen(false);
    setExtraProducts([]);
    setExtraSuppliers([]);
    createMutation.reset();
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
          ? `${p.brand.name} · dual · $${money(p.costPrice ?? 0)}/kg`
          : `${p.brand.name} · ${p.baseUnit.symbol} · $${money(p.costPrice ?? 0)}`,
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

  function selectProduct(line: LineDraft, productId: string) {
    const product = productsById.get(productId);
    updateLine(line.key, {
      productId,
      qtyMode: "base",
      quantity: product?.dualMode ? "1" : "1",
      unitCost:
        product?.costPrice != null ? moneyForm(product.costPrice) : line.unitCost,
      salePrice:
        product != null ? moneyForm(product.salePrice) : "",
      unitSalePrice:
        product?.dualMode && product.unitSalePrice != null
          ? moneyForm(product.unitSalePrice)
          : "",
      updatePrices: false,
      expiresAt: "",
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
      if (product.dualMode && line.qtyMode === "units") {
        const units = parseQtyInput(line.quantity);
        if (!Number.isInteger(units)) {
          toast.error(`${product.name}: las unidades intactas deben ser enteras`);
          return;
        }
      }
      items.push({
        productId: product.id,
        quantity,
        unitCost,
        expiresAt:
          product.trackExpiry && line.expiresAt
            ? new Date(line.expiresAt)
            : null,
        salePrice: line.updatePrices ? parseMoneyInput(line.salePrice) : null,
        unitSalePrice:
          line.updatePrices && product.dualMode
            ? parseMoneyInput(line.unitSalePrice)
            : null,
      });
    }

    if (items.length === 0) {
      toast.error("Agregá al menos un producto");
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
        description="Buscá proveedor y productos. Podés crearlos al momento si no existen."
        size="3xl"
        bodyClassName="space-y-0"
        footer={
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">
                Total estimado:{" "}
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
                disabled={createMutation.isPending}
              >
                {createMutation.isPending ? "Guardando…" : "Guardar compra"}
              </Button>
            </div>
          </div>
        }
      >
        <form id="purchase-create-form" className="space-y-5" onSubmit={submit}>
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
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium tracking-tight">Ítems</h3>
                <p className="text-[11px] text-muted-foreground">
                  Solo productos del catálogo (no sándwiches).
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLines((prev) => [...prev, newLine()])}
              >
                <Plus className="h-4 w-4" />
                Línea
              </Button>
            </div>

            {productsQuery.isLoading && <SkeletonLines rows={2} />}

            <div className="space-y-3">
              {lines.map((line, index) => {
                const product = productsById.get(line.productId);
                const dual = Boolean(product?.dualMode);
                const allowsDecimal =
                  line.qtyMode === "units" ? false : productAllowsDecimal(product);
                const decimals = qtyMaxDecimals(product);
                const qtyLabel = !product
                  ? "Cantidad"
                  : dual && line.qtyMode === "units"
                    ? "Unidades intactas"
                    : `Cantidad (${dual ? "kg" : product.baseUnit.symbol})`;
                const costLabel = !product
                  ? "Costo u."
                  : dual && line.qtyMode === "units"
                    ? "Costo por unidad"
                    : dual
                      ? "Costo por kg"
                      : `Costo / ${product.baseUnit.symbol}`;
                const baseQty = resolveLineQty(line, product);
                const unitCostBase = resolveLineUnitCost(line, product);
                const lineTotal = baseQty > 0 ? baseQty * unitCostBase : 0;

                return (
                  <div
                    key={line.key}
                    className="space-y-3 rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Línea {index + 1}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-muted-foreground"
                        disabled={lines.length === 1}
                        onClick={() =>
                          setLines((prev) => prev.filter((l) => l.key !== line.key))
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>

                    <EntitySearchField
                      label="Producto *"
                      placeholder="Buscar producto (no sándwiches)…"
                      options={productOptions}
                      valueId={line.productId}
                      onSelect={(id) => selectProduct(line, id)}
                      onClear={() =>
                        updateLine(line.key, {
                          productId: "",
                          quantity: "1",
                          unitCost: "",
                          qtyMode: "base",
                          updatePrices: false,
                          salePrice: "",
                          unitSalePrice: "",
                          expiresAt: "",
                        })
                      }
                      onCreateRequest={(q) => {
                        setProductCreateName(q);
                        setProductCreateLineKey(line.key);
                        setProductCreateOpen(true);
                      }}
                      createLabel={(q) =>
                        q ? `Crear producto “${q}”` : "Crear producto"
                      }
                    />

                    {product && (
                      <div className="rounded-xl border border-border/80 bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {product.brand.name}
                        </span>
                        {" · "}
                        {product.dualMode
                          ? `Dual · ${formatQtyDisplay(product.unitWeight ?? 0, true, 3)} kg/u`
                          : `Unidad ${product.baseUnit.name} (${product.baseUnit.symbol})`}
                        {product.costPrice != null && (
                          <>
                            {" · "}
                            Costo actual $
                            {money(product.costPrice)}
                            {product.dualMode ? "/kg" : ""}
                          </>
                        )}
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {dual && (
                        <label className="block space-y-1.5 sm:col-span-2 lg:col-span-1">
                          <span className="text-sm font-medium">Medir en</span>
                          <select
                            className={fieldClass}
                            value={line.qtyMode}
                            onChange={(e) => {
                              const qtyMode = e.target.value as QtyMode;
                              updateLine(line.key, {
                                qtyMode,
                                quantity: qtyMode === "units" ? "1" : "1",
                                unitCost:
                                  product?.costPrice != null
                                    ? qtyMode === "units" && product.unitWeight
                                      ? moneyForm(
                                          product.costPrice * product.unitWeight,
                                        )
                                      : moneyForm(product.costPrice)
                                    : line.unitCost,
                              });
                            }}
                          >
                            <option value="base">Kilogramos</option>
                            <option value="units">Unidades intactas</option>
                          </select>
                        </label>
                      )}

                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">{qtyLabel}</span>
                        <input
                          className={cn(fieldClass, "tabular-nums")}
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

                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">{costLabel}</span>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                            $
                          </span>
                          <input
                            className={cn(fieldClass, "pl-7 tabular-nums")}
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

                      <div className="flex flex-col justify-end rounded-xl border border-border bg-muted/30 px-3 py-2">
                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                          Subtotal
                        </p>
                        <p className="font-display text-lg font-semibold tabular-nums">
                          ${money(lineTotal)}
                        </p>
                        {dual && line.qtyMode === "units" && baseQty > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            = {formatQtyDisplay(baseQty, true, 3)} kg · $
                            {money(unitCostBase)}/kg
                          </p>
                        )}
                      </div>
                    </div>

                    {product?.trackExpiry && (
                      <label className="block max-w-xs space-y-1.5">
                        <span className="text-sm font-medium">Vencimiento del lote</span>
                        <input
                          type="date"
                          className={fieldClass}
                          value={line.expiresAt}
                          onChange={(e) =>
                            updateLine(line.key, { expiresAt: e.target.value })
                          }
                        />
                      </label>
                    )}

                    {product && (
                      <div className="space-y-3 rounded-xl border border-dashed border-border p-3">
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-input"
                            checked={line.updatePrices}
                            onChange={(e) =>
                              updateLine(line.key, {
                                updatePrices: e.target.checked,
                                salePrice:
                                  line.salePrice || moneyForm(product.salePrice),
                                unitSalePrice:
                                  line.unitSalePrice ||
                                  (product.unitSalePrice != null
                                    ? moneyForm(product.unitSalePrice)
                                    : ""),
                              })
                            }
                          />
                          Actualizar precios de venta al guardar
                        </label>
                        {line.updatePrices && (
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="block space-y-1.5">
                              <span className="text-sm font-medium">
                                {dual ? "Precio venta / kg" : "Precio venta"}
                              </span>
                              <div className="relative">
                                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                                  $
                                </span>
                                <input
                                  className={cn(fieldClass, "pl-7 tabular-nums")}
                                  inputMode="numeric"
                                  value={line.salePrice}
                                  onChange={(e) =>
                                    updateLine(line.key, {
                                      salePrice: formatMoneyTyping(e.target.value),
                                    })
                                  }
                                />
                              </div>
                            </label>
                            {dual && (
                              <label className="block space-y-1.5">
                                <span className="text-sm font-medium">
                                  Precio por cuarta
                                </span>
                                <div className="relative">
                                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                                    $
                                  </span>
                                  <input
                                    className={cn(fieldClass, "pl-7 tabular-nums")}
                                    inputMode="numeric"
                                    value={line.unitSalePrice}
                                    onChange={(e) =>
                                      updateLine(line.key, {
                                        unitSalePrice: formatMoneyTyping(
                                          e.target.value,
                                        ),
                                      })
                                    }
                                  />
                                </div>
                              </label>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </form>
      </Modal>

      <ProductFormModal
        open={productCreateOpen}
        nested
        defaultName={productCreateName}
        onClose={() => {
          setProductCreateOpen(false);
          setProductCreateLineKey(null);
        }}
        onCreated={(product) => {
          setExtraProducts((prev) => [...prev.filter((p) => p.id !== product.id), product]);
          void queryClient.invalidateQueries({
            queryKey: ["products-for-purchases"],
          });
          if (productCreateLineKey) {
            setLines((prev) =>
              prev.map((l) =>
                l.key === productCreateLineKey
                  ? {
                      ...l,
                      productId: product.id,
                      qtyMode: "base",
                      quantity: "1",
                      unitCost:
                        product.costPrice != null
                          ? moneyForm(product.costPrice)
                          : "",
                      salePrice: moneyForm(product.salePrice),
                      unitSalePrice:
                        product.dualMode && product.unitSalePrice != null
                          ? moneyForm(product.unitSalePrice)
                          : "",
                      updatePrices: false,
                    }
                  : l,
              ),
            );
          }
          setProductCreateLineKey(null);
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
                createSupplierMutation.isPending || supplierForm.name.trim().length < 2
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
