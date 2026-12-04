import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Filter,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  calculateGrossMarginPercent,
  calculateMarkupPercent,
  calculateSandwichSaleTotal,
  type CreateSandwichRecipeInput,
  type UpdateSandwichRecipeInput,
} from "@cabana/shared";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SkeletonLines, SkeletonTableRows } from "@/components/ui/skeleton";
import { ApiClientError } from "@/services/api";
import { getBrands, getProducts, getUnits, type ProductDto } from "@/services/catalog";
import {
  createSandwichRecipe,
  deleteSandwichRecipe,
  getSandwichRecipes,
  previewSandwichCost,
  recalculateSandwichRecipe,
  updateSandwichRecipe,
  type SandwichRecipeDto,
} from "@/services/sandwiches";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";
import {
  formatMoneyTyping,
  formatQtyDisplay,
  formatQtyTyping,
  parseMoneyInput,
  parseQtyInput,
} from "@/lib/input-format";
import { cn } from "@/lib/utils";

type StatusFilter = "active" | "inactive" | "all";
type SortKey = "name" | "finalPrice";
type SortDir = "asc" | "desc";
type StatusConfirm = "activate" | "deactivate";

type SaveVars =
  | { mode: "create"; input: CreateSandwichRecipeInput }
  | { mode: "update"; id: string; input: UpdateSandwichRecipeInput };

type DraftItem = {
  key: string;
  ingredientId: string;
  quantity: string;
};

type DraftForm = {
  name: string;
  description: string;
  extraCost: string;
  finalPrice: string;
  items: DraftItem[];
};

const PAGE_SIZE = 12;

const emptyDraft = (): DraftForm => ({
  name: "",
  description: "",
  extraCost: "",
  finalPrice: "",
  items: [],
});

function moneyAr(value: number) {
  return value.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function moneyToForm(value: number) {
  return value.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function isKgUnit(symbol?: string | null) {
  const s = (symbol ?? "").toLowerCase();
  return s === "kg" || s === "kilo" || s === "kilos";
}

function qtyDecimalsForUnit(symbol?: string | null) {
  return isKgUnit(symbol) ? 3 : 4;
}

function formatMoney(value?: number | null) {
  if (value === undefined || value === null || Number.isNaN(value)) return "—";
  return `$${moneyAr(value)}`;
}

function formatPercent(value?: number | null) {
  if (value === undefined || value === null || Number.isNaN(value)) return "—";
  return `${formatQtyDisplay(value, true, 2)}%`;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiClientError ? error.message : fallback;
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium",
        active ? "bg-accent/15 text-accent" : "bg-muted text-muted-foreground",
      )}
    >
      {active ? "Activo" : "Inactivo"}
    </span>
  );
}

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) return <ArrowUpDown className="h-3.5 w-3.5 opacity-40" />;
  return dir === "asc" ? (
    <ArrowUp className="h-3.5 w-3.5" />
  ) : (
    <ArrowDown className="h-3.5 w-3.5" />
  );
}

function DetailField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1 rounded-lg bg-muted/40 px-3 py-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="break-words text-sm font-medium leading-snug text-foreground">
        {children}
      </div>
    </div>
  );
}

function MoneyInput({
  value,
  onChange,
  placeholder,
  disabled,
  id,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
        $
      </span>
      <input
        id={id}
        className="h-10 w-full rounded-md border border-input bg-background pl-7 pr-3 text-sm"
        inputMode="numeric"
        value={value}
        placeholder={placeholder ?? "0,00"}
        disabled={disabled}
        onChange={(e) => onChange(formatMoneyTyping(e.target.value))}
      />
    </div>
  );
}

export function SandwichesSection({ embedded = false }: { embedded?: boolean } = {}) {
  const queryClient = useQueryClient();
  const canCreate = useAuthStore((s) => s.hasPermission("sandwiches:create"));
  const canEdit = useAuthStore((s) => s.hasPermission("sandwiches:edit"));
  const canSeeCost = useAuthStore((s) => s.hasPermission("products:sensitive"));

  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(1);

  const [detailRecipe, setDetailRecipe] = useState<SandwichRecipeDto | null>(null);
  const [statusConfirm, setStatusConfirm] = useState<StatusConfirm | null>(null);
  const [removeConfirm, setRemoveConfirm] = useState(false);

  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<SandwichRecipeDto | null>(null);
  const [draft, setDraft] = useState<DraftForm>(emptyDraft);
  const [formError, setFormError] = useState<string | null>(null);
  const [ingredientSearch, setIngredientSearch] = useState("");
  const [ingredientMenuOpen, setIngredientMenuOpen] = useState(false);
  const [focusQtyKey, setFocusQtyKey] = useState<string | null>(null);
  const ingredientBoxRef = useRef<HTMLDivElement>(null);
  const qtyInputRefs = useRef(new Map<string, HTMLInputElement>());

  const isEditing = editingRecipe != null;

  const brandsQuery = useQuery({ queryKey: ["brands"], queryFn: getBrands });
  const unitsQuery = useQuery({ queryKey: ["units"], queryFn: getUnits });
  const productsQuery = useQuery({
    queryKey: ["products-for-sandwiches"],
    queryFn: () => getProducts({ includeInactive: false }),
  });
  const recipesQuery = useQuery({
    queryKey: ["sandwich-recipes", query, statusFilter, page, sortKey, sortDir],
    queryFn: () =>
      getSandwichRecipes({
        q: query.trim() || undefined,
        status: statusFilter,
        page,
        limit: PAGE_SIZE,
        sortBy: sortKey,
        sortDir,
      }),
    placeholderData: (prev) => prev,
  });
  const recipesBooting = recipesQuery.isPending && !recipesQuery.data;
  const sandwichProductsQuery = useQuery({
    queryKey: ["sandwich-recipes", "product-ids"],
    queryFn: () => getSandwichRecipes({ status: "all" }),
    enabled: recipeModalOpen,
  });

  const recipes = useMemo(() => recipesQuery.data?.data ?? [], [recipesQuery.data?.data]);
  const products = useMemo(() => productsQuery.data?.data ?? [], [productsQuery.data?.data]);
  const brands = useMemo(() => brandsQuery.data?.data ?? [], [brandsQuery.data?.data]);
  const units = useMemo(() => unitsQuery.data?.data ?? [], [unitsQuery.data?.data]);

  const meta = recipesQuery.data?.meta;
  const totalCount = meta?.total ?? 0;
  const totalPages = Math.max(1, meta?.totalPages ?? 1);
  const safePage = Math.min(page, totalPages);

  const simbolBrand = useMemo(() => brands.find((b) => b.code === "SIMBOL") ?? null, [brands]);
  const unitBase = useMemo(() => units.find((u) => u.code === "UNIT") ?? null, [units]);

  const productById = useMemo(() => {
    const map = new Map<string, ProductDto>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const activeFilterCount = statusFilter !== "active" ? 1 : 0;

  useEffect(() => {
    setPage(1);
  }, [query, statusFilter, sortKey, sortDir]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    if (!ingredientMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!ingredientBoxRef.current?.contains(e.target as Node)) {
        setIngredientMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [ingredientMenuOpen]);

  useEffect(() => {
    if (!focusQtyKey) return;
    const el = qtyInputRefs.current.get(focusQtyKey);
    if (el) {
      el.focus();
      el.select();
    }
    setFocusQtyKey(null);
  }, [focusQtyKey, draft.items]);

  useEffect(() => {
    if (!detailRecipe) return;
    const fresh = recipes.find((r) => r.id === detailRecipe.id);
    if (fresh && fresh !== detailRecipe && fresh.updatedAt >= detailRecipe.updatedAt) {
      setDetailRecipe(fresh);
    }
  }, [recipes, detailRecipe]);

  function unitAllowsDecimal(unitId: string | undefined, symbol: string | undefined) {
    return Boolean(units.find((u) => u.id === unitId)?.allowsDecimal) || isKgUnit(symbol);
  }

  const extraCostNum = parseMoneyInput(draft.extraCost);
  const typedFinalPrice = parseMoneyInput(draft.finalPrice);

  const previewItems = useMemo(
    () =>
      draft.items
        .filter((i) => i.ingredientId && parseQtyInput(i.quantity) > 0)
        .map((i, index) => ({
          ingredientId: i.ingredientId,
          quantity: parseQtyInput(i.quantity),
          sortOrder: index,
          layerLabel: "extra" as const,
        })),
    [draft.items],
  );

  const previewQuery = useQuery({
    queryKey: ["sandwich-cost-preview", previewItems, extraCostNum],
    queryFn: () =>
      previewSandwichCost({
        items: previewItems,
        extraCost: extraCostNum,
      }),
    enabled: recipeModalOpen && previewItems.length > 0,
    placeholderData: (prev) => prev,
  });
  const preview = previewQuery.data?.data;

  const localIngredientSaleTotal = useMemo(
    () =>
      previewItems.reduce((sum, item) => {
        const sale = productById.get(item.ingredientId)?.salePrice ?? 0;
        return sum + sale * item.quantity;
      }, 0),
    [previewItems, productById],
  );

  const localCost = useMemo(
    () =>
      previewItems.reduce((sum, item) => {
        const cost = productById.get(item.ingredientId)?.costPrice ?? 0;
        return sum + cost * item.quantity;
      }, 0) + extraCostNum,
    [previewItems, productById, extraCostNum],
  );

  const localSuggested = useMemo(() => {
    if (preview?.suggestedPrice !== undefined) return preview.suggestedPrice;
    return calculateSandwichSaleTotal(localIngredientSaleTotal, extraCostNum);
  }, [preview?.suggestedPrice, localIngredientSaleTotal, extraCostNum]);

  const ingredientSaleTotal =
    preview?.ingredientSaleTotal ??
    (previewItems.length > 0 ? localIngredientSaleTotal : undefined);
  const totalCost = canSeeCost
    ? (preview?.totalCost ?? (localCost > 0 ? localCost : undefined))
    : undefined;
  const finalPriceNum = typedFinalPrice > 0 ? typedFinalPrice : localSuggested;
  const grossMargin =
    totalCost !== undefined ? calculateGrossMarginPercent(finalPriceNum, totalCost) : null;
  const markup = totalCost !== undefined ? calculateMarkupPercent(finalPriceNum, totalCost) : null;
  const negativeMargin =
    totalCost !== undefined && finalPriceNum > 0 && finalPriceNum < totalCost;

  const sandwichProductIds = useMemo(
    () => new Set((sandwichProductsQuery.data?.data ?? []).map((r) => r.productId)),
    [sandwichProductsQuery.data?.data],
  );

  const filteredIngredients = useMemo(() => {
    const q = ingredientSearch.trim().toLowerCase();
    const usedIds = new Set(draft.items.map((i) => i.ingredientId));
    const available = products.filter((p) => !sandwichProductIds.has(p.id) && !usedIds.has(p.id));
    if (!q) return available.slice(0, 12);
    return available
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku?.toLowerCase().includes(q) ||
          p.barcode?.toLowerCase().includes(q) ||
          p.category?.name.toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [products, sandwichProductIds, ingredientSearch, draft.items]);

  async function invalidateAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["sandwich-recipes"] }),
      queryClient.invalidateQueries({ queryKey: ["products-for-sandwiches"] }),
      queryClient.invalidateQueries({ queryKey: ["pos-catalog"] }),
      queryClient.invalidateQueries({ queryKey: ["products"] }),
    ]);
  }

  function resetForm() {
    setRecipeModalOpen(false);
    setEditingRecipe(null);
    setDraft(emptyDraft());
    setFormError(null);
    setIngredientSearch("");
    setIngredientMenuOpen(false);
  }

  const saveMutation = useMutation({
    mutationFn: (vars: SaveVars) =>
      vars.mode === "update"
        ? updateSandwichRecipe(vars.id, vars.input)
        : createSandwichRecipe(vars.input),
    onSuccess: async (res, vars) => {
      const recipe = res.data;
      resetForm();
      toast.success(
        vars.mode === "update"
          ? `Sándwich “${recipe.name}” actualizado.`
          : `Sándwich “${recipe.name}” creado.`,
      );
      setDetailRecipe(recipe);
      await invalidateAll();
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateSandwichRecipe(id, { isActive }),
    onSuccess: async (res) => {
      const recipe = res.data;
      setStatusConfirm(null);
      toast.success(
        recipe.isActive
          ? `“${recipe.name}” quedó activo.`
          : `“${recipe.name}” quedó desactivado. Ya no aparece en ventas.`,
      );
      if (
        (statusFilter === "active" && !recipe.isActive) ||
        (statusFilter === "inactive" && recipe.isActive)
      ) {
        setDetailRecipe(null);
      } else {
        setDetailRecipe(recipe);
      }
      await invalidateAll();
    },
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => deleteSandwichRecipe(id),
    onSuccess: async (res) => {
      setRemoveConfirm(false);
      setDetailRecipe(null);
      toast.success(
        res.data.action === "deleted"
          ? "Sándwich eliminado."
          : "Sándwich desactivado (ya tenía ventas).",
      );
      await invalidateAll();
    },
  });

  const recalcMutation = useMutation({
    mutationFn: (id: string) => recalculateSandwichRecipe(id),
    onSuccess: async (res) => {
      setDetailRecipe(res.data);
      toast.success(`Costos de “${res.data.name}” recalculados.`);
      await invalidateAll();
    },
  });

  function resetDetailMutations() {
    statusMutation.reset();
    removeMutation.reset();
    recalcMutation.reset();
  }

  function closeDetail() {
    setStatusConfirm(null);
    setRemoveConfirm(false);
    setDetailRecipe(null);
    resetDetailMutations();
  }

  function openDetail(recipe: SandwichRecipeDto) {
    resetDetailMutations();
    setDetailRecipe(recipe);
  }

  function openCreateModal() {
    setDetailRecipe(null);
    setEditingRecipe(null);
    setDraft(emptyDraft());
    setFormError(null);
    setIngredientSearch("");
    setIngredientMenuOpen(false);
    saveMutation.reset();
    resetDetailMutations();
    setRecipeModalOpen(true);
  }

  function openEditModal(recipe: SandwichRecipeDto) {
    setDetailRecipe(null);
    setEditingRecipe(recipe);
    setDraft({
      name: recipe.name,
      description: recipe.description ?? "",
      extraCost: moneyToForm(recipe.extraCost ?? 0),
      finalPrice: moneyToForm(recipe.finalPrice),
      items: recipe.items.map((item, index) => {
        const symbol = item.ingredient.baseUnit.symbol;
        return {
          key: item.id ?? `${item.ingredientId}-${index}`,
          ingredientId: item.ingredientId,
          quantity: formatQtyDisplay(
            item.quantity,
            unitAllowsDecimal(item.ingredient.baseUnit.id, symbol),
            qtyDecimalsForUnit(symbol),
          ),
        };
      }),
    });
    setFormError(null);
    setIngredientSearch("");
    setIngredientMenuOpen(false);
    saveMutation.reset();
    resetDetailMutations();
    setRecipeModalOpen(true);
  }

  function closeRecipeModal() {
    if (saveMutation.isPending) return;
    const resume = editingRecipe;
    resetForm();
    saveMutation.reset();
    if (resume) {
      const fresh = recipes.find((r) => r.id === resume.id);
      setDetailRecipe(fresh ?? resume);
    }
  }

  function pickIngredient(product: ProductDto) {
    if (draft.items.some((i) => i.ingredientId === product.id)) {
      setFormError("Ese ingrediente ya está en la receta.");
      setIngredientMenuOpen(false);
      setIngredientSearch("");
      return;
    }
    const key = `${product.id}-${Date.now()}`;
    setDraft((d) => ({
      ...d,
      items: [...d.items, { key, ingredientId: product.id, quantity: "" }],
    }));
    setIngredientSearch("");
    setIngredientMenuOpen(false);
    setFormError(null);
    setFocusQtyKey(key);
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir(key === "name" ? "asc" : "desc");
  }

  function setupError() {
    if (isEditing) return null;
    if (brandsQuery.isError) return "No se pudieron cargar las marcas.";
    if (unitsQuery.isError) return "No se pudieron cargar las unidades.";
    if (brandsQuery.isSuccess && !simbolBrand) {
      return "No existe la marca SIMBOL. Creala antes de cargar sándwiches.";
    }
    if (unitsQuery.isSuccess && !unitBase) {
      return "No existe la unidad UNIT. Creala antes de cargar sándwiches.";
    }
    return null;
  }

  function validateDraft(): string | null {
    if (draft.name.trim().length < 2) return "Indicá el nombre del sándwich.";
    const blocked = setupError();
    if (blocked) return blocked;
    if (!isEditing && (!simbolBrand || !unitBase)) {
      return "Todavía se están cargando la marca y la unidad. Probá de nuevo en un momento.";
    }
    if (draft.items.length === 0) return "Agregá al menos un ingrediente.";
    if (draft.items.some((i) => parseQtyInput(i.quantity) <= 0)) {
      return "Indicá una cantidad mayor a 0 para cada ingrediente.";
    }
    if (draft.finalPrice.trim() && typedFinalPrice <= 0) {
      return "El precio final debe ser mayor a 0.";
    }
    if (!draft.finalPrice.trim() && localSuggested <= 0) {
      return "Indicá el precio final o cargá ingredientes con precio de venta.";
    }
    return null;
  }

  function submitRecipe(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const invalid = validateDraft();
    if (invalid) {
      setFormError(invalid);
      return;
    }

    const items = draft.items.map((item, index) => ({
      ingredientId: item.ingredientId,
      quantity: parseQtyInput(item.quantity),
      sortOrder: index,
      layerLabel: "extra" as const,
    }));
    const description = draft.description.trim() || null;
    // Siempre enviar el precio efectivo (tipado o calculado) para no conservar
    // un override viejo cuando el usuario deja el campo vacío.
    const finalPrice = finalPriceNum > 0 ? finalPriceNum : undefined;

    if (editingRecipe) {
      saveMutation.mutate({
        mode: "update",
        id: editingRecipe.id,
        input: {
          name: draft.name.trim(),
          description,
          extraCost: extraCostNum,
          finalPrice,
          items,
          syncProductPrice: true,
        },
      });
      return;
    }

    if (!simbolBrand || !unitBase) return;
    saveMutation.mutate({
      mode: "create",
      input: {
        name: draft.name.trim(),
        description,
        extraCost: extraCostNum,
        finalPrice,
        product: {
          brandId: simbolBrand.id,
          baseUnitId: unitBase.id,
          name: draft.name.trim(),
          description,
        },
        items,
      },
    });
  }

  const canSaveForm = isEditing ? canEdit : canCreate;
  const formBusy = saveMutation.isPending;
  const visibleFormError =
    formError ??
    setupError() ??
    (saveMutation.isError
      ? errorMessage(saveMutation.error, "No se pudo guardar el sándwich.")
      : null);

  const detailError = recalcMutation.error ?? statusMutation.error ?? removeMutation.error;
  const detailBusy =
    statusMutation.isPending || removeMutation.isPending || recalcMutation.isPending;

  const insufficientItems = detailRecipe
    ? detailRecipe.items.filter((item) => item.ingredient.stockAvailable < item.quantity)
    : [];

  const editingBrandName = editingRecipe?.product.brand.name ?? simbolBrand?.name ?? "SIMBOL";
  const editingUnitLabel = editingRecipe
    ? `${editingRecipe.product.baseUnit.name} (${editingRecipe.product.baseUnit.symbol})`
    : unitBase
      ? `${unitBase.name} (${unitBase.symbol})`
      : "UNIT";

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col gap-3 overflow-hidden">
      <header className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          {!embedded && (
            <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
              Sándwiches
            </h1>
          )}
          <p className="text-xs text-muted-foreground sm:text-sm">
            Recetas de Cabaña El Símbol. La venta se hace desde Ventas.
          </p>
        </div>
        {canCreate && (
          <Button type="button" className="w-full sm:w-auto" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Nuevo sándwich
          </Button>
        )}
      </header>

      {recipesQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {errorMessage(recipesQuery.error, "No se pudieron cargar los sándwiches.")}
        </div>
      )}
      {productsQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {errorMessage(productsQuery.error, "No se pudieron cargar los ingredientes.")}
        </div>
      )}

      <div className="shrink-0 space-y-2">
        <div className="flex gap-2">
          <input
            className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"
            placeholder="Buscar por nombre…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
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
          <div className="grid gap-3 rounded-xl border border-border bg-card/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Estado</span>
              <select
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              >
                <option value="active">Solo activos</option>
                <option value="inactive">Solo inactivos</option>
                <option value="all">Todos</option>
              </select>
            </label>
            <div className="flex items-end">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setStatusFilter("active")}
              >
                Limpiar filtros
              </Button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 md:hidden">
          <label className="sr-only" htmlFor="sandwiches-sort">
            Ordenar
          </label>
          <select
            id="sandwiches-sort"
            className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"
            value={`${sortKey}:${sortDir}`}
            onChange={(e) => {
              const [key, dir] = e.target.value.split(":") as [SortKey, SortDir];
              setSortKey(key);
              setSortDir(dir);
            }}
          >
            <option value="name:asc">Nombre A–Z</option>
            <option value="name:desc">Nombre Z–A</option>
            <option value="finalPrice:asc">Precio ↑</option>
            <option value="finalPrice:desc">Precio ↓</option>
          </select>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:hidden">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
          {recipesBooting && <SkeletonLines rows={5} />}
          {!recipesBooting && !recipesQuery.isError && recipes.length === 0 && (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              No hay sándwiches con esos criterios.
            </p>
          )}
          {recipes.map((recipe) => (
            <button
              key={recipe.id}
              type="button"
              className="w-full rounded-xl border border-border bg-card p-3.5 text-left shadow-sm transition-colors active:bg-muted/50"
              onClick={() => openDetail(recipe)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">{recipe.name}</p>
                  {recipe.description && (
                    <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                      {recipe.description}
                    </p>
                  )}
                </div>
                <StatusBadge active={recipe.isActive} />
              </div>
              <div className="mt-3 flex items-end justify-between gap-3 text-sm">
                <span className="font-medium">{formatMoney(recipe.finalPrice)}</span>
                {canSeeCost && (
                  <span className="text-xs text-muted-foreground">
                    Costo {formatMoney(recipe.totalCost)}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
        {totalCount > 0 && (
          <div className="mt-2 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-3 text-sm">
            <p className="text-xs text-muted-foreground">
              {totalCount} · Pág. {safePage}/{totalPages}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Anterior
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Siguiente
              </Button>
            </div>
          </div>
        )}
      </div>

      <section className="hidden min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:flex">
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
              <tr>
                <th className="px-4 py-2.5 font-medium">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 hover:text-foreground"
                    onClick={() => toggleSort("name")}
                  >
                    Sándwich
                    <SortIcon active={sortKey === "name"} dir={sortDir} />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-medium">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 hover:text-foreground"
                    onClick={() => toggleSort("finalPrice")}
                  >
                    Precio
                    <SortIcon active={sortKey === "finalPrice"} dir={sortDir} />
                  </button>
                </th>
                {canSeeCost && <th className="px-4 py-2.5 font-medium">Costo</th>}
                <th className="px-4 py-2.5 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody
              className={
                recipesQuery.isFetching && !recipesBooting
                  ? "opacity-70 transition-opacity"
                  : undefined
              }
            >
              {recipesBooting && (
                <SkeletonTableRows rows={8} cols={canSeeCost ? 4 : 3} />
              )}
              {!recipesBooting &&
                recipes.map((recipe) => (
                  <tr
                    key={recipe.id}
                    className="cursor-pointer border-t border-border transition-colors hover:bg-muted/40"
                    onClick={() => openDetail(recipe)}
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium">{recipe.name}</div>
                      {recipe.description && (
                        <div className="line-clamp-1 text-xs text-muted-foreground">
                          {recipe.description}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">{formatMoney(recipe.finalPrice)}</td>
                    {canSeeCost && (
                      <td className="px-4 py-3">{formatMoney(recipe.totalCost)}</td>
                    )}
                    <td className="px-4 py-3">
                      <StatusBadge active={recipe.isActive} />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!recipesBooting && !recipesQuery.isError && recipes.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              No hay sándwiches con esos criterios.
            </p>
          )}
        </div>

        {totalCount > 0 && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
            <p className="text-muted-foreground">
              {totalCount} sándwich{totalCount === 1 ? "" : "es"}
              {" · "}
              Página {safePage} de {totalPages}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Anterior
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Siguiente
              </Button>
            </div>
          </div>
        )}
      </section>

      <Modal
        open={Boolean(detailRecipe)}
        onClose={closeDetail}
        title={detailRecipe?.name ?? "Sándwich"}
        size="xl"
        headerExtra={
          detailRecipe ? (
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge active={detailRecipe.isActive} />
              <span className="text-sm text-muted-foreground">
                {detailRecipe.product.brand.name}
              </span>
            </div>
          ) : undefined
        }
        footer={
          detailRecipe ? (
            <div className="space-y-2">
              {detailError && (
                <p className="text-sm text-destructive">
                  {errorMessage(detailError, "No se pudo completar la acción.")}
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  onClick={closeDetail}
                >
                  Cerrar
                </Button>
                {canEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      "w-full sm:w-auto",
                      detailRecipe.isActive &&
                        "border-destructive/40 text-destructive hover:bg-destructive/10",
                    )}
                    disabled={detailBusy}
                    onClick={() => {
                      statusMutation.reset();
                      setStatusConfirm(detailRecipe.isActive ? "deactivate" : "activate");
                    }}
                  >
                    {statusMutation.isPending
                      ? "Guardando…"
                      : detailRecipe.isActive
                        ? "Desactivar"
                        : "Activar"}
                  </Button>
                )}
                {canEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full border-destructive/40 text-destructive hover:bg-destructive/10 sm:w-auto"
                    disabled={detailBusy}
                    onClick={() => {
                      removeMutation.reset();
                      setRemoveConfirm(true);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Eliminar
                  </Button>
                )}
                {canEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full sm:w-auto"
                    disabled={detailBusy}
                    onClick={() => {
                      recalcMutation.reset();
                      recalcMutation.mutate(detailRecipe.id);
                    }}
                  >
                    {recalcMutation.isPending ? "Recalculando…" : "Recalcular"}
                  </Button>
                )}
                {canEdit && (
                  <Button
                    type="button"
                    className="w-full sm:w-auto"
                    disabled={detailBusy}
                    onClick={() => openEditModal(detailRecipe)}
                  >
                    <Pencil className="h-4 w-4" />
                    Editar
                  </Button>
                )}
              </div>
            </div>
          ) : undefined
        }
      >
        {detailRecipe && (
          <div className="space-y-5 sm:space-y-6">
            {detailRecipe.description && (
              <p className="text-sm text-muted-foreground">{detailRecipe.description}</p>
            )}

            {insufficientItems.length > 0 && (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                <p className="font-medium">Stock insuficiente para preparar 1 unidad</p>
                <p className="mt-1">
                  {insufficientItems.map((item) => item.ingredient.name).join(", ")}
                </p>
              </div>
            )}

            <section className="space-y-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Precios
              </h3>
              <div
                className={cn(
                  "grid gap-2.5 sm:grid-cols-2",
                  canSeeCost && "lg:grid-cols-4",
                )}
              >
                <DetailField label="Suma ingredientes">
                  {formatMoney(
                    detailRecipe.ingredientSaleTotal ??
                      detailRecipe.items.reduce(
                        (sum, item) => sum + (item.lineSaleSubtotal ?? 0),
                        0,
                      ),
                  )}
                </DetailField>
                <DetailField label="Costo extra">
                  {formatMoney(detailRecipe.extraCost ?? 0)}
                </DetailField>
                <DetailField label="Precio calculado">
                  {formatMoney(detailRecipe.suggestedPrice ?? detailRecipe.finalPrice)}
                </DetailField>
                <DetailField label="Precio de venta">
                  <span className="font-display text-base text-primary">
                    {formatMoney(detailRecipe.finalPrice)}
                  </span>
                </DetailField>
                {canSeeCost && (
                  <>
                    <DetailField label="Costo total">
                      {formatMoney(detailRecipe.totalCost)}
                    </DetailField>
                    <DetailField label="Margen bruto">
                      {formatPercent(detailRecipe.grossMarginPercent)}
                    </DetailField>
                  </>
                )}
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Ingredientes
              </h3>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {detailRecipe.items.map((item) => {
                  const symbol = item.ingredient.baseUnit.symbol;
                  const allowsDecimal = unitAllowsDecimal(item.ingredient.baseUnit.id, symbol);
                  const decimals = qtyDecimalsForUnit(symbol);
                  const lowStock = item.ingredient.stockAvailable < item.quantity;
                  return (
                    <li
                      key={item.id ?? item.ingredientId}
                      className="flex flex-col gap-1 px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{item.ingredient.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatQtyDisplay(item.quantity, allowsDecimal, decimals)} {symbol}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:justify-end">
                        <span
                          className={cn(
                            lowStock ? "font-medium text-destructive" : "text-muted-foreground",
                          )}
                        >
                          Stock:{" "}
                          {formatQtyDisplay(item.ingredient.stockAvailable, allowsDecimal, decimals)}{" "}
                          {symbol}
                        </span>
                        <span className="text-muted-foreground">
                          P.venta: {formatMoney(item.unitSalePrice ?? item.ingredient.salePrice)}
                        </span>
                        <span className="font-medium text-foreground">
                          Subtotal: {formatMoney(item.lineSaleSubtotal)}
                        </span>
                        {canSeeCost && (
                          <span className="text-muted-foreground">
                            Costo: {formatMoney(item.lineCost)}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(detailRecipe && statusConfirm)}
        onClose={() => {
          if (statusMutation.isPending) return;
          setStatusConfirm(null);
          statusMutation.reset();
        }}
        title={statusConfirm === "activate" ? "Activar sándwich" : "Desactivar sándwich"}
        size="md"
        nested
        footer={
          detailRecipe && statusConfirm ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={statusMutation.isPending}
                onClick={() => {
                  setStatusConfirm(null);
                  statusMutation.reset();
                }}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant={statusConfirm === "deactivate" ? "outline" : "default"}
                className={cn(
                  "w-full sm:w-auto",
                  statusConfirm === "deactivate" &&
                    "border-destructive/40 text-destructive hover:bg-destructive/10",
                )}
                disabled={statusMutation.isPending}
                onClick={() =>
                  statusMutation.mutate({
                    id: detailRecipe.id,
                    isActive: statusConfirm === "activate",
                  })
                }
              >
                {statusMutation.isPending
                  ? "Guardando…"
                  : statusConfirm === "activate"
                    ? "Sí, activar"
                    : "Sí, desactivar"}
              </Button>
            </div>
          ) : undefined
        }
      >
        {detailRecipe && statusConfirm && (
          <div className="space-y-3 text-sm">
            {statusConfirm === "deactivate" ? (
              <p>
                Vas a desactivar <span className="font-medium">{detailRecipe.name}</span>. Dejará
                de aparecer en ventas; la receta se conserva.
              </p>
            ) : (
              <p>
                Vas a volver a activar <span className="font-medium">{detailRecipe.name}</span>.
                Aparecerá de nuevo en ventas.
              </p>
            )}
            {statusMutation.isError && (
              <p className="text-destructive">
                {errorMessage(statusMutation.error, "No se pudo cambiar el estado.")}
              </p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(detailRecipe && removeConfirm)}
        onClose={() => {
          if (removeMutation.isPending) return;
          setRemoveConfirm(false);
          removeMutation.reset();
        }}
        title="Eliminar sándwich"
        size="md"
        nested
        footer={
          detailRecipe && removeConfirm ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={removeMutation.isPending}
                onClick={() => {
                  setRemoveConfirm(false);
                  removeMutation.reset();
                }}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full border-destructive/40 text-destructive hover:bg-destructive/10 sm:w-auto"
                disabled={removeMutation.isPending}
                onClick={() => removeMutation.mutate(detailRecipe.id)}
              >
                {removeMutation.isPending ? "Procesando…" : "Sí, eliminar"}
              </Button>
            </div>
          ) : undefined
        }
      >
        {detailRecipe && removeConfirm && (
          <div className="space-y-3 text-sm">
            <p>
              Vas a eliminar <span className="font-medium">{detailRecipe.name}</span>.
            </p>
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-muted-foreground">
              Si nunca se vendió se borra por completo. Si ya tiene ventas, se desactiva para
              conservar el historial.
            </p>
            {removeMutation.isError && (
              <p className="text-destructive">
                {errorMessage(removeMutation.error, "No se pudo eliminar el sándwich.")}
              </p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={recipeModalOpen}
        onClose={closeRecipeModal}
        title={isEditing ? "Editar sándwich" : "Nuevo sándwich"}
        size="2xl"
        footer={
          <div className="space-y-2">
            {visibleFormError && <p className="text-sm text-destructive">{visibleFormError}</p>}
            {negativeMargin && (
              <p className="text-sm text-amber-600 dark:text-amber-400">
                El precio final es menor al costo: el margen es negativo.
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={formBusy}
                onClick={closeRecipeModal}
              >
                Cancelar
              </Button>
              {canSaveForm && (
                <Button
                  type="submit"
                  form="sandwich-recipe-form"
                  className="w-full sm:w-auto"
                  disabled={formBusy || setupError() !== null}
                >
                  {formBusy ? "Guardando…" : isEditing ? "Guardar cambios" : "Guardar sándwich"}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <form id="sandwich-recipe-form" className="space-y-5" onSubmit={submitRecipe}>
          <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
            <section className="min-w-0 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Marca</span>
                  <div className="flex h-10 items-center rounded-md border border-border bg-muted/40 px-3 text-sm font-medium">
                    {editingBrandName}
                  </div>
                </div>
                <div className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Unidad</span>
                  <div className="flex h-10 items-center rounded-md border border-border bg-muted/40 px-3 text-sm font-medium">
                    {editingUnitLabel}
                  </div>
                </div>

                <label className="block space-y-1 text-sm sm:col-span-2">
                  <span className="text-muted-foreground">Nombre *</span>
                  <input
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    placeholder="Jamón y queso"
                    disabled={!canSaveForm}
                  />
                </label>

                <label className="block space-y-1 text-sm sm:col-span-2">
                  <span className="text-muted-foreground">Descripción</span>
                  <textarea
                    className="min-h-[64px] w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm"
                    rows={2}
                    value={draft.description}
                    onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                    placeholder="Opcional"
                    disabled={!canSaveForm}
                  />
                </label>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                  Ingredientes
                </p>

                <div className="relative" ref={ingredientBoxRef}>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                      className="h-10 w-full rounded-md border border-input bg-background py-2 pl-9 pr-3 text-sm"
                      placeholder={
                        productsQuery.isLoading ? "Cargando productos…" : "Buscar ingrediente…"
                      }
                      value={ingredientSearch}
                      disabled={!canSaveForm || productsQuery.isLoading}
                      onFocus={() => setIngredientMenuOpen(true)}
                      onChange={(e) => {
                        setIngredientSearch(e.target.value);
                        setIngredientMenuOpen(true);
                      }}
                    />
                  </div>
                  {ingredientMenuOpen && canSaveForm && (
                    <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-border bg-card shadow-lg">
                      {filteredIngredients.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted"
                          onClick={() => pickIngredient(p)}
                        >
                          <span className="min-w-0 truncate font-medium">{p.name}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {p.baseUnit.symbol}
                            {p.category?.name ? ` · ${p.category.name}` : ""}
                          </span>
                        </button>
                      ))}
                      {filteredIngredients.length === 0 && (
                        <p className="px-3 py-3 text-sm text-muted-foreground">
                          {ingredientSearch.trim()
                            ? "Sin coincidencias."
                            : "No hay más ingredientes disponibles."}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <p className="text-xs text-muted-foreground">
                  En kg usá coma: 0,300 = 300 g (hasta 3 decimales).
                </p>

                <div className="space-y-2">
                  {draft.items.map((item) => {
                    const product = productById.get(item.ingredientId);
                    const recipeItem = editingRecipe?.items.find(
                      (i) => i.ingredientId === item.ingredientId,
                    );
                    const previewLine = preview?.lines.find(
                      (line) => line.ingredientId === item.ingredientId,
                    );
                    const symbol = product?.baseUnit.symbol ?? recipeItem?.ingredient.baseUnit.symbol;
                    const unitId = product?.baseUnitId ?? recipeItem?.ingredient.baseUnit.id;
                    const allowsDecimal = unitAllowsDecimal(unitId, symbol);
                    const maxDecimals = qtyDecimalsForUnit(symbol);
                    const stockHint = recipeItem?.ingredient.stockAvailable;
                    const qty = parseQtyInput(item.quantity);
                    const unitSale =
                      previewLine?.unitSalePrice ??
                      product?.salePrice ??
                      recipeItem?.unitSalePrice ??
                      recipeItem?.ingredient.salePrice ??
                      0;
                    const lineSubtotal =
                      previewLine?.lineSaleSubtotal ??
                      (qty > 0 ? unitSale * qty : 0);
                    return (
                      <div
                        key={item.key}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5"
                      >
                        <div className="min-w-0 flex-1 basis-40">
                          <p className="truncate text-sm font-medium">
                            {product?.name ?? recipeItem?.ingredient.name ?? "Ingrediente"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatMoney(unitSale)} / {symbol || "u"}
                            {stockHint != null
                              ? ` · Stock ${formatQtyDisplay(stockHint, allowsDecimal, maxDecimals)}`
                              : ""}
                            {isKgUnit(symbol) ? " · 0,300 = 300 g" : ""}
                          </p>
                        </div>
                        <div className="relative w-28 shrink-0">
                          <input
                            ref={(el) => {
                              if (el) qtyInputRefs.current.set(item.key, el);
                              else qtyInputRefs.current.delete(item.key);
                            }}
                            className="h-9 w-full rounded-md border border-input bg-background px-2 pr-8 text-sm"
                            inputMode={allowsDecimal ? "decimal" : "numeric"}
                            value={item.quantity}
                            placeholder={allowsDecimal ? "0,300" : "0"}
                            onChange={(e) =>
                              setDraft((d) => ({
                                ...d,
                                items: d.items.map((row) =>
                                  row.key === item.key
                                    ? {
                                        ...row,
                                        quantity: formatQtyTyping(
                                          e.target.value,
                                          allowsDecimal,
                                          maxDecimals,
                                        ),
                                      }
                                    : row,
                                ),
                              }))
                            }
                            disabled={!canSaveForm}
                          />
                          {symbol && (
                            <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted-foreground">
                              {symbol}
                            </span>
                          )}
                        </div>
                        <div className="w-24 shrink-0 text-right">
                          <p className="text-[11px] text-muted-foreground">Subtotal</p>
                          <p className="text-sm font-semibold tabular-nums">
                            {qty > 0 ? formatMoney(lineSubtotal) : "—"}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label="Quitar ingrediente"
                          disabled={!canSaveForm}
                          onClick={() =>
                            setDraft((d) => ({
                              ...d,
                              items: d.items.filter((row) => row.key !== item.key),
                            }))
                          }
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    );
                  })}
                  {draft.items.length === 0 && (
                    <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                      Buscá y elegí un producto; después indicá la cantidad.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-sm">
                  <span className="text-muted-foreground">
                    Costo extra{" "}
                    <span className="font-normal">(opcional)</span>
                  </span>
                  <MoneyInput
                    value={draft.extraCost}
                    onChange={(next) => setDraft((d) => ({ ...d, extraCost: next }))}
                    disabled={!canSaveForm}
                  />
                </label>
                <div className="space-y-1 text-sm">
                  <label className="text-muted-foreground" htmlFor="sandwich-final-price">
                    Precio final{" "}
                    <span className="font-normal">(editable)</span>
                  </label>
                  <MoneyInput
                    id="sandwich-final-price"
                    value={draft.finalPrice}
                    placeholder={localSuggested > 0 ? moneyToForm(localSuggested) : "0,00"}
                    onChange={(next) => setDraft((d) => ({ ...d, finalPrice: next }))}
                    disabled={!canSaveForm}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full"
                    disabled={!canSaveForm || localSuggested <= 0}
                    onClick={() =>
                      setDraft((d) => ({ ...d, finalPrice: moneyToForm(localSuggested) }))
                    }
                  >
                    Usar calculado
                  </Button>
                </div>
              </div>
            </section>

            <aside className="min-w-0 space-y-4">
              <div className="overflow-hidden rounded-xl border border-border bg-gradient-to-b from-[#2a3a24] to-[#1b301b] p-5 text-primary-foreground shadow-sm">
                <p className="mb-4 text-center font-display text-lg">
                  {draft.name.trim() || "Tu sándwich"}
                </p>
                <div className="mx-auto flex w-full max-w-[260px] flex-col items-center gap-1.5">
                  {draft.items.length === 0 ? (
                    <div className="flex h-40 w-full items-center justify-center rounded-lg border border-dashed border-white/20 text-sm text-white/60">
                      Sin ingredientes aún
                    </div>
                  ) : (
                    [...draft.items].reverse().map((item) => {
                      const product = productById.get(item.ingredientId);
                      const recipeItem = editingRecipe?.items.find(
                        (i) => i.ingredientId === item.ingredientId,
                      );
                      const symbol =
                        product?.baseUnit.symbol ?? recipeItem?.ingredient.baseUnit.symbol ?? "";
                      return (
                        <div
                          key={item.key}
                          className="flex w-full items-center justify-between rounded-md bg-[#e8e0d3] px-4 py-2 text-sm font-medium text-[#1b301b] shadow-sm"
                        >
                          <span className="truncate">
                            {product?.name ?? recipeItem?.ingredient.name ?? "Ingrediente"}
                          </span>
                          <span className="ml-2 shrink-0 opacity-80">
                            {item.quantity || "—"} {symbol}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                <h2 className="font-display text-lg text-primary">Precio del sándwich</h2>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-muted-foreground">Suma ingredientes</p>
                    <p className="font-medium">
                      {formatMoney(
                        ingredientSaleTotal ??
                          (previewItems.length > 0 ? localIngredientSaleTotal : undefined),
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Costo extra</p>
                    <p className="font-medium">{formatMoney(extraCostNum)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Precio calculado</p>
                    <p className="font-medium">
                      {localSuggested > 0 ? formatMoney(localSuggested) : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Precio final</p>
                    <p className="font-medium">
                      {finalPriceNum > 0 ? formatMoney(finalPriceNum) : "—"}
                    </p>
                  </div>
                  {canSeeCost && (
                    <>
                      <div>
                        <p className="text-muted-foreground">Costo total</p>
                        <p className="font-medium">{formatMoney(totalCost)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Margen bruto</p>
                        <p className={cn("font-medium", negativeMargin && "text-destructive")}>
                          {formatPercent(grossMargin)}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Recargo s/ costo</p>
                        <p className={cn("font-medium", negativeMargin && "text-destructive")}>
                          {formatPercent(markup)}
                        </p>
                      </div>
                    </>
                  )}
                </div>
                {previewQuery.isError && (
                  <p className="text-xs text-destructive">
                    {errorMessage(previewQuery.error, "No se pudo calcular la vista previa.")}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Precio calculado = Σ (precio venta × cantidad) + costo extra. Podés
                  modificar el precio final si querés.
                </p>
              </div>
            </aside>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function SandwichesPage() {
  return <SandwichesSection />;
}
