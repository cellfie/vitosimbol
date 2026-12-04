import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  formatMoneyTyping,
  formatQtyTyping,
  parseMoneyInput,
  parseQtyInput,
} from "@/lib/input-format";
import { cn } from "@/lib/utils";
import { ApiClientError } from "@/services/api";
import {
  createCategory,
  createProduct,
  getBrands,
  getCategories,
  getUnits,
  type CategoryDto,
  type ProductDto,
} from "@/services/catalog";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

const emptyForm = () => ({
  brandId: "",
  categoryId: "",
  baseUnitId: "",
  name: "",
  description: "",
  barcode: "",
  costPrice: "",
  salePrice: "",
  unitSalePrice: "",
  minStock: "",
  dualMode: false,
  unitWeight: "",
  trackExpiry: false,
});

function categoryLabel(c: CategoryDto) {
  return c.name;
}

export function ProductFormModal({
  open,
  onClose,
  onCreated,
  nested = false,
  defaultName = "",
  title = "Nuevo producto",
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (product: ProductDto) => void;
  nested?: boolean;
  defaultName?: string;
  title?: string;
}) {
  const queryClient = useQueryClient();
  const canSeeCost = useAuthStore((s) => s.hasPermission("products:sensitive"));
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [categorySearch, setCategorySearch] = useState("");
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const categoryBoxRef = useRef<HTMLDivElement>(null);

  const brandsQuery = useQuery({
    queryKey: ["brands"],
    queryFn: getBrands,
    enabled: open,
  });
  const unitsQuery = useQuery({
    queryKey: ["units"],
    queryFn: getUnits,
    enabled: open,
  });
  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: () => getCategories(),
    enabled: open,
  });

  const brands = brandsQuery.data?.data ?? [];
  const units = useMemo(
    () => (unitsQuery.data?.data ?? []).filter((u) => u.isActive !== false),
    [unitsQuery.data?.data],
  );
  const categories = useMemo(() => categoriesQuery.data?.data ?? [], [categoriesQuery.data?.data]);
  const selectedUnit = units.find((u) => u.id === form.baseUnitId);
  const qtyAllowsDecimal = form.dualMode
    ? true
    : Boolean(selectedUnit?.allowsDecimal);
  const qtySymbol = form.dualMode ? "kg" : (selectedUnit?.symbol ?? "");

  const filteredCategories = useMemo(() => {
    const list = categories.filter(
      (c) => c.brandId === form.brandId && c.isActive !== false,
    );
    const q = categorySearch.trim().toLowerCase();
    if (!q) return list.slice(0, 12);
    return list.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 12);
  }, [categories, form.brandId, categorySearch]);

  const selectedCategory = categories.find((c) => c.id === form.categoryId) ?? null;
  const exactCategoryMatch = filteredCategories.some(
    (c) => c.name.toLowerCase() === categorySearch.trim().toLowerCase(),
  );

  useEffect(() => {
    if (!open) return;
    setForm({ ...emptyForm(), name: defaultName });
    setCategorySearch("");
    setCategoryMenuOpen(false);
    setFormError(null);
    createMutation.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultName]);

  useEffect(() => {
    if (!categoryMenuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (!categoryBoxRef.current?.contains(e.target as Node)) {
        setCategoryMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [categoryMenuOpen]);

  const createMutation = useMutation({
    mutationFn: createProduct,
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["products-for-purchases"] }),
        queryClient.invalidateQueries({ queryKey: ["categories"] }),
      ]);
      toast.success("Producto creado");
      onCreated(res.data);
      onClose();
    },
  });

  const categoryMutation = useMutation({
    mutationFn: createCategory,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      setForm((f) => ({ ...f, categoryId: res.data.id }));
      setCategorySearch(res.data.name);
      setCategoryModalOpen(false);
      setNewCategoryName("");
      toast.success("Categoría creada");
    },
  });

  function onQtyChange(
    field: "minStock" | "unitWeight",
    raw: string,
    allowsDecimal: boolean,
    maxDecimals = 4,
  ) {
    setForm((f) => ({
      ...f,
      [field]: formatQtyTyping(raw, allowsDecimal, maxDecimals),
    }));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!form.name.trim()) {
      setFormError("Indicá el nombre del producto.");
      return;
    }
    if (!form.brandId) {
      setFormError("Elegí una marca.");
      return;
    }
    if (!form.baseUnitId && !form.dualMode) {
      setFormError("Elegí la unidad base.");
      return;
    }
    if (!form.salePrice.trim() || parseMoneyInput(form.salePrice) < 0) {
      setFormError(
        form.dualMode
          ? "Indicá el precio de venta por kg."
          : "Indicá el precio de venta.",
      );
      return;
    }
    if (form.dualMode && !form.unitSalePrice.trim()) {
      setFormError("Indicá el precio por cuarta.");
      return;
    }
    if (form.dualMode && !form.unitWeight.trim()) {
      setFormError("Indicá el peso de una unidad intacta (ej. 0,250 kg).");
      return;
    }
    if (!form.costPrice.trim()) {
      setFormError("Indicá el costo del producto.");
      return;
    }

    const kgUnit = units.find((u) => u.code === "KG");
    createMutation.mutate({
      brandId: form.brandId,
      categoryId: form.categoryId || null,
      baseUnitId: form.dualMode ? (kgUnit?.id ?? form.baseUnitId) : form.baseUnitId,
      name: form.name.trim(),
      description: form.description || null,
      barcode: form.barcode || null,
      costPrice: parseMoneyInput(form.costPrice),
      salePrice: parseMoneyInput(form.salePrice),
      unitSalePrice: form.dualMode ? parseMoneyInput(form.unitSalePrice) : null,
      minStock: parseQtyInput(form.minStock),
      initialStock: 0,
      initialIntactUnits: form.dualMode ? 0 : undefined,
      dualMode: form.dualMode,
      unitWeight: form.dualMode ? parseQtyInput(form.unitWeight) : null,
      trackExpiry: form.trackExpiry,
    });
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={title}
        size="xl"
        nested={nested}
        headerExtra={
          <button
            type="button"
            role="switch"
            aria-checked={form.dualMode}
            onClick={() => {
              const dualMode = !form.dualMode;
              const kgUnit = units.find((u) => u.code === "KG");
              setForm((f) => ({
                ...f,
                dualMode,
                baseUnitId: dualMode ? (kgUnit?.id ?? f.baseUnitId) : f.baseUnitId,
                unitWeight: dualMode ? f.unitWeight : "",
                unitSalePrice: dualMode ? f.unitSalePrice : "",
                minStock: "",
              }));
            }}
            className={cn(
              "group inline-flex items-center gap-2.5 rounded-full border px-2.5 py-1 transition-all duration-200",
              form.dualMode
                ? "border-primary/30 bg-primary/10"
                : "border-border bg-muted/40 hover:bg-muted/70",
            )}
          >
            <span
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200",
                form.dualMode ? "bg-primary" : "bg-muted-foreground/30",
              )}
            >
              <span
                className={cn(
                  "inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out",
                  form.dualMode ? "translate-x-6" : "translate-x-1",
                )}
              />
            </span>
            <span
              className={cn(
                "pr-1 text-sm font-medium transition-colors",
                form.dualMode ? "text-primary" : "text-muted-foreground",
              )}
            >
              Modo dual
            </span>
          </button>
        }
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form="purchase-product-create-form"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Guardando…" : "Crear producto"}
            </Button>
          </div>
        }
      >
        <form id="purchase-product-create-form" className="space-y-4" onSubmit={submit}>
          <p className="text-xs text-muted-foreground">
            El stock se carga con la compra; acá solo definís el producto y sus precios.
          </p>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Marca *</span>
              <select
                className={fieldClass}
                required
                value={form.brandId}
                onChange={(e) => {
                  setForm((f) => ({ ...f, brandId: e.target.value, categoryId: "" }));
                  setCategorySearch("");
                }}
              >
                <option value="">Seleccionar</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="relative" ref={categoryBoxRef}>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Categoría</span>
                <input
                  className={fieldClass}
                  placeholder={
                    form.brandId ? "Buscar categoría…" : "Elegí una marca primero"
                  }
                  disabled={!form.brandId}
                  value={
                    categoryMenuOpen
                      ? categorySearch
                      : selectedCategory
                        ? categoryLabel(selectedCategory)
                        : categorySearch
                  }
                  onFocus={() => {
                    setCategoryMenuOpen(true);
                    setCategorySearch(
                      selectedCategory
                        ? categoryLabel(selectedCategory)
                        : categorySearch,
                    );
                  }}
                  onChange={(e) => {
                    setCategorySearch(e.target.value);
                    setCategoryMenuOpen(true);
                    if (form.categoryId) setForm((f) => ({ ...f, categoryId: "" }));
                  }}
                />
              </label>
              {categoryMenuOpen && form.brandId && (
                <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-border bg-card shadow-lg">
                  {filteredCategories.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={cn(
                        "block w-full px-3 py-2 text-left text-sm hover:bg-muted",
                        form.categoryId === c.id && "bg-primary/10 text-primary",
                      )}
                      onClick={() => {
                        setForm((f) => ({ ...f, categoryId: c.id }));
                        setCategorySearch(categoryLabel(c));
                        setCategoryMenuOpen(false);
                      }}
                    >
                      {categoryLabel(c)}
                    </button>
                  ))}
                  {filteredCategories.length === 0 && (
                    <p className="px-3 py-2 text-sm text-muted-foreground">
                      Sin coincidencias.
                    </p>
                  )}
                  {categorySearch.trim() && !exactCategoryMatch && (
                    <button
                      type="button"
                      className="block w-full border-t border-border px-3 py-2.5 text-left text-sm font-medium text-primary hover:bg-muted"
                      onClick={() => {
                        setNewCategoryName(categorySearch.trim());
                        setCategoryModalOpen(true);
                        setCategoryMenuOpen(false);
                      }}
                    >
                      Crear categoría “{categorySearch.trim()}”
                    </button>
                  )}
                </div>
              )}
            </div>

            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Unidad base *</span>
              <select
                className={cn(fieldClass, "disabled:opacity-70")}
                required
                disabled={form.dualMode}
                value={form.baseUnitId}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    baseUnitId: e.target.value,
                    minStock: "",
                  }))
                }
              >
                <option value="">Seleccionar</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.symbol})
                  </option>
                ))}
              </select>
              {form.dualMode && (
                <span className="text-xs text-muted-foreground">
                  En modo dual la base es siempre kilogramo.
                </span>
              )}
            </label>
          </div>

          {form.dualMode && (
            <div className="grid gap-3 rounded-xl border border-primary/15 bg-gradient-to-br from-primary/[0.06] to-transparent p-3 sm:grid-cols-2">
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Peso por unidad (kg) *</span>
                <input
                  className={fieldClass}
                  inputMode="decimal"
                  required
                  value={form.unitWeight}
                  onChange={(e) => onQtyChange("unitWeight", e.target.value, true, 3)}
                  placeholder="0,250"
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Stock mínimo (kg)</span>
                <input
                  className={fieldClass}
                  inputMode="decimal"
                  value={form.minStock}
                  onChange={(e) => onQtyChange("minStock", e.target.value, true, 3)}
                  placeholder="0,500"
                />
              </label>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block space-y-1.5 text-sm sm:col-span-2">
              <span className="font-medium">Nombre *</span>
              <input
                className={fieldClass}
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Código de barras</span>
              <input
                className={fieldClass}
                value={form.barcode}
                onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
              />
            </label>

            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">
                {form.dualMode ? "Costo (kg) *" : "Costo *"}
              </span>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  $
                </span>
                <input
                  className={cn(fieldClass, "pl-7")}
                  inputMode="numeric"
                  required
                  value={form.costPrice}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      costPrice: formatMoneyTyping(e.target.value),
                    }))
                  }
                  placeholder="0,00"
                />
              </div>
            </label>

            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">
                {form.dualMode ? "Precio por kg *" : "Precio venta *"}
              </span>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  $
                </span>
                <input
                  className={cn(fieldClass, "pl-7")}
                  inputMode="numeric"
                  required
                  value={form.salePrice}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      salePrice: formatMoneyTyping(e.target.value),
                    }))
                  }
                  placeholder="0,00"
                />
              </div>
            </label>

            {form.dualMode ? (
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">Precio por cuarta *</span>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                    $
                  </span>
                  <input
                    className={cn(fieldClass, "pl-7")}
                    inputMode="numeric"
                    required
                    value={form.unitSalePrice}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        unitSalePrice: formatMoneyTyping(e.target.value),
                      }))
                    }
                    placeholder="0,00"
                  />
                </div>
              </label>
            ) : (
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">
                  Stock mínimo{qtySymbol ? ` (${qtySymbol})` : ""}
                </span>
                <input
                  className={fieldClass}
                  inputMode={qtyAllowsDecimal ? "decimal" : "numeric"}
                  value={form.minStock}
                  onChange={(e) =>
                    onQtyChange("minStock", e.target.value, qtyAllowsDecimal)
                  }
                  placeholder={qtyAllowsDecimal ? "0,000" : "0"}
                  disabled={!form.baseUnitId}
                />
              </label>
            )}

            <label className="block space-y-1.5 text-sm sm:col-span-2 lg:col-span-3">
              <span className="font-medium">Descripción</span>
              <input
                className={fieldClass}
                value={form.description}
                onChange={(e) =>
                  setForm((f) => ({ ...f, description: e.target.value }))
                }
                placeholder="Opcional"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={form.trackExpiry}
              onChange={(e) =>
                setForm((f) => ({ ...f, trackExpiry: e.target.checked }))
              }
            />
            Controlar vencimientos por lote
          </label>

          {(formError || createMutation.isError) && (
            <p className="text-sm text-destructive">
              {formError ??
                (createMutation.error instanceof ApiClientError
                  ? createMutation.error.message
                  : "No se pudo crear el producto")}
            </p>
          )}
          {!canSeeCost && (
            <p className="text-xs text-muted-foreground">
              El costo se usa para la compra y el inventario.
            </p>
          )}
        </form>
      </Modal>

      <Modal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        title="Nueva categoría"
        nested
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCategoryModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={categoryMutation.isPending || !newCategoryName.trim()}
              onClick={() => {
                if (!form.brandId) return;
                categoryMutation.mutate({
                  brandId: form.brandId,
                  name: newCategoryName.trim(),
                });
              }}
            >
              {categoryMutation.isPending ? "Creando…" : "Crear"}
            </Button>
          </div>
        }
      >
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">Nombre</span>
          <input
            className={fieldClass}
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            autoFocus
          />
        </label>
      </Modal>
    </>
  );
}
