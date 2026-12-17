import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Pencil,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  INVENTORY_MOVEMENT_LABELS,
  type InventoryMovementType,
  type UpdateProductInput,
} from "@cabana/shared";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SkeletonLines, SkeletonTableRows } from "@/components/ui/skeleton";
import { ApiClientError } from "@/services/api";
import {
  createCategory,
  createProduct,
  getBrands,
  getCategories,
  getProducts,
  getUnits,
  updateProduct,
  type CategoryDto,
  type ProductDto,
} from "@/services/catalog";
import {
  closeInventoryUnit,
  createInventoryAdjustment,
  createInventoryEntry,
  createInventoryWaste,
  getInventoryBalances,
  getInventoryMovements,
  openInventoryUnit,
  type InventoryBalanceDto,
} from "@/services/inventory";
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

type MovementMode = "entry" | "adjustment" | "waste";
type StatusFilter = "active" | "inactive" | "all";
type SortKey = "name" | "salePrice" | "stock" | "brand";
type SortDir = "asc" | "desc";

const PAGE_SIZE = 12;
const MOVEMENT_PAGE_SIZE = 8;

const emptyProductForm = () => ({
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
  initialStock: "",
  initialIntactUnits: "",
  initialExpiresAt: "",
  dualMode: false,
  unitWeight: "",
  trackExpiry: false,
});

function categoryLabel(c: CategoryDto) {
  return c.name;
}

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

function qtyToForm(value: number, allowsDecimal: boolean, maxDecimals = 4) {
  return formatQtyDisplay(value, allowsDecimal, maxDecimals);
}

function roundQty(n: number, decimals = 4) {
  return Number(n.toFixed(decimals));
}

/** Stock actual sobre el que opera el ajuste (unidades intactas o cantidad abierta). */
function currentStockForAdjustment(
  balance: InventoryBalanceDto | undefined,
  asIntactUnits: boolean,
) {
  if (!balance) return 0;
  return asIntactUnits ? balance.intactUnits : balance.quantity;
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

export function ProductsSection() {
  const queryClient = useQueryClient();
  const canCreate = useAuthStore((s) => s.hasPermission("products:create"));
  const canEdit = useAuthStore((s) => s.hasPermission("products:edit"));
  const canSeeCost = useAuthStore((s) => s.hasPermission("products:sensitive"));
  const canViewInventory = useAuthStore((s) => s.hasPermission("inventory:view"));
  const canCreateInventory = useAuthStore((s) => s.hasPermission("inventory:create"));
  const canAuthorizeInventory = useAuthStore((s) => s.hasPermission("inventory:authorize"));
  const canMoveStock = canCreateInventory || canAuthorizeInventory;

  const [brandFilter, setBrandFilter] = useState("");
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const [stockMin, setStockMin] = useState("");
  const [stockMax, setStockMax] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(1);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [categorySearch, setCategorySearch] = useState("");
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const categoryBoxRef = useRef<HTMLDivElement>(null);

  const [detailProduct, setDetailProduct] = useState<ProductDto | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusConfirm, setStatusConfirm] = useState<"activate" | "deactivate" | null>(
    null,
  );
  const [unitActionConfirm, setUnitActionConfirm] = useState<"open" | "close" | null>(
    null,
  );
  const [movementProduct, setMovementProduct] = useState<ProductDto | null>(null);
  const [movementMode, setMovementMode] = useState<MovementMode>("entry");
  const [movementsPage, setMovementsPage] = useState(1);
  const [movementForm, setMovementForm] = useState({
    quantity: "",
    quantityChange: "",
    unitCost: "",
    reason: "",
    expiresAt: "",
    allowNegative: false,
    asIntactUnits: false,
    type: "WASTE" as "WASTE" | "EXPIRY",
  });

  const brandsQuery = useQuery({ queryKey: ["brands"], queryFn: getBrands });
  const unitsQuery = useQuery({ queryKey: ["units"], queryFn: getUnits });
  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: () => getCategories(),
  });
  const stockFilterActive = stockMin !== "" || stockMax !== "" || sortKey === "stock";
  const minSalePrice = priceMin !== "" && !Number.isNaN(Number(priceMin)) ? Number(priceMin) : undefined;
  const maxSalePrice = priceMax !== "" && !Number.isNaN(Number(priceMax)) ? Number(priceMax) : undefined;

  const productsQuery = useQuery({
    queryKey: [
      "products",
      brandFilter,
      query,
      statusFilter,
      page,
      sortKey,
      sortDir,
      minSalePrice,
      maxSalePrice,
      stockFilterActive,
      stockMin,
      stockMax,
    ],
    queryFn: () =>
      getProducts({
        brandId: brandFilter || undefined,
        q: query || undefined,
        status: statusFilter,
        sortBy: sortKey === "stock" ? "name" : sortKey,
        sortDir,
        minSalePrice,
        maxSalePrice,
        ...(stockFilterActive
          ? { limit: 5000 }
          : { page, limit: PAGE_SIZE }),
      }),
    placeholderData: (prev) => prev,
  });
  const balancesQuery = useQuery({
    queryKey: ["inventory-balances", "products-table", statusFilter],
    queryFn: () =>
      getInventoryBalances({
        includeZero: true,
        includeInactive: statusFilter !== "active",
      }),
    enabled: canViewInventory,
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });
  const productMovementsQuery = useQuery({
    queryKey: ["inventory-movements", movementProduct?.id, movementsPage],
    queryFn: () =>
      getInventoryMovements({
        productId: movementProduct!.id,
        limit: MOVEMENT_PAGE_SIZE,
        page: movementsPage,
      }),
    enabled: Boolean(movementProduct) && canViewInventory,
    placeholderData: (prev) => prev,
  });
  const productsBooting = productsQuery.isPending && !productsQuery.data;
  const movementsMeta = productMovementsQuery.data?.meta;
  const movementsTotalPages = Math.max(1, movementsMeta?.totalPages ?? 1);
  const movementsSafePage = Math.min(movementsPage, movementsTotalPages);
  const movementsTotal = movementsMeta?.total ?? 0;

  useEffect(() => {
    if (movementsPage > movementsTotalPages) setMovementsPage(movementsTotalPages);
  }, [movementsPage, movementsTotalPages]);
  const balancesByProduct = useMemo(() => {
    const map = new Map<string, InventoryBalanceDto>();
    for (const row of balancesQuery.data?.data ?? []) {
      map.set(row.productId, row);
    }
    return map;
  }, [balancesQuery.data?.data]);

  const filteredProducts = useMemo(() => {
    let list = productsQuery.data?.data ?? [];
    if (!stockFilterActive) return list;

    const minStock = stockMin !== "" ? Number(stockMin) : null;
    const maxStock = stockMax !== "" ? Number(stockMax) : null;

    list = list.filter((product) => {
      const stockQty = balancesByProduct.get(product.id)?.totalKg ?? 0;
      if (minStock != null && !Number.isNaN(minStock) && stockQty < minStock) return false;
      if (maxStock != null && !Number.isNaN(maxStock) && stockQty > maxStock) return false;
      return true;
    });

    if (sortKey === "stock") {
      const dir = sortDir === "asc" ? 1 : -1;
      list = [...list].sort((a, b) => {
        const sa = balancesByProduct.get(a.id)?.totalKg ?? 0;
        const sb = balancesByProduct.get(b.id)?.totalKg ?? 0;
        return (sa - sb) * dir;
      });
    }

    return list;
  }, [
    productsQuery.data?.data,
    balancesByProduct,
    stockFilterActive,
    stockMin,
    stockMax,
    sortKey,
    sortDir,
  ]);

  const serverMeta = productsQuery.data?.meta;
  const totalCount = stockFilterActive
    ? filteredProducts.length
    : (serverMeta?.total ?? filteredProducts.length);
  const totalPages = stockFilterActive
    ? Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE))
    : Math.max(1, serverMeta?.totalPages ?? 1);
  const safePage = Math.min(page, totalPages);
  const pagedProducts = useMemo(() => {
    if (!stockFilterActive) return filteredProducts;
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage, stockFilterActive]);

  useEffect(() => {
    setPage(1);
  }, [brandFilter, query, statusFilter, priceMin, priceMax, stockMin, stockMax, sortKey, sortDir]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (statusFilter !== "active") count += 1;
    if (priceMin !== "" || priceMax !== "") count += 1;
    if (stockMin !== "" || stockMax !== "") count += 1;
    return count;
  }, [statusFilter, priceMin, priceMax, stockMin, stockMax]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir(key === "name" || key === "brand" ? "asc" : "desc");
  }

  function SortIcon({ column }: { column: SortKey }) {
    if (sortKey !== column) return <ArrowUpDown className="h-3.5 w-3.5 opacity-40" />;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5" />
    );
  }

  function clearFilters() {
    setStatusFilter("active");
    setPriceMin("");
    setPriceMax("");
    setStockMin("");
    setStockMax("");
  }

  const units = unitsQuery.data?.data ?? [];
  const brands = brandsQuery.data?.data ?? [];
  const categories = useMemo(
    () => categoriesQuery.data?.data ?? [],
    [categoriesQuery.data?.data],
  );

  const [form, setForm] = useState(emptyProductForm);
  const [newCategoryName, setNewCategoryName] = useState("");

  const brandCategories = useMemo(
    () => categories.filter((c) => !form.brandId || c.brandId === form.brandId),
    [categories, form.brandId],
  );

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return brandCategories;
    return brandCategories.filter((c) => categoryLabel(c).toLowerCase().includes(q));
  }, [brandCategories, categorySearch]);

  const selectedCategory = brandCategories.find((c) => c.id === form.categoryId) ?? null;
  const exactCategoryMatch = brandCategories.some(
    (c) => categoryLabel(c).toLowerCase() === categorySearch.trim().toLowerCase(),
  );
  const selectedUnit = units.find((u) => u.id === form.baseUnitId) ?? null;
  const qtyAllowsDecimal = form.dualMode
    ? true
    : Boolean(selectedUnit?.allowsDecimal);
  const qtySymbol = form.dualMode ? "kg" : (selectedUnit?.symbol ?? "");

  useEffect(() => {
    if (!categoryMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!categoryBoxRef.current?.contains(e.target as Node)) {
        setCategoryMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [categoryMenuOpen]);

  const isEditing = editingProductId != null;
  const editingIntactUnits = editingProductId
    ? (balancesByProduct.get(editingProductId)?.intactUnits ?? 0)
    : 0;
  const dualLockOff = isEditing && form.dualMode && editingIntactUnits > 0;

  const createMutation = useMutation({
    mutationFn: createProduct,
    onSuccess: async (res) => {
      setFormError(null);
      toast.success(`Producto “${res.data.name}” creado.`);
      setDetailProduct(res.data);
      closeProductModal();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-balances"] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-movements"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-catalog"] }),
      ]);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateProductInput }) =>
      updateProduct(id, input),
    onSuccess: async (res) => {
      const updated = res.data;
      setFormError(null);
      toast.success(`Producto “${updated.name}” actualizado.`);
      setProductModalOpen(false);
      setCategoryModalOpen(false);
      setCategoryMenuOpen(false);
      setEditingProductId(null);
      setForm(emptyProductForm());
      setCategorySearch("");
      setDetailProduct(updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-catalog"] }),
      ]);
    },
  });

  const categoryMutation = useMutation({
    mutationFn: createCategory,
    onSuccess: async (res) => {
      const created = res.data;
      setForm((f) => ({ ...f, categoryId: created.id }));
      setCategorySearch(categoryLabel(created));
      setCategoryModalOpen(false);
      setNewCategoryName("");
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateProduct(id, { isActive }),
    onSuccess: async (res) => {
      const activating = res.data.isActive;
      setStatusConfirm(null);
      toast.success(
        activating
          ? `“${res.data.name}” quedó activo.`
          : `“${res.data.name}” quedó desactivado. Ya no aparece en ventas ni compras.`,
      );
      if (statusFilter === "active" && !activating) {
        setDetailProduct(null);
      } else if (statusFilter === "inactive" && activating) {
        setDetailProduct(null);
      } else {
        setDetailProduct(res.data);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["pos-catalog"] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-balances"] }),
        queryClient.invalidateQueries({ queryKey: ["sandwich-recipes"] }),
      ]);
    },
  });

  const productSavePending = createMutation.isPending || updateMutation.isPending;
  const productSaveError = createMutation.error || updateMutation.error;

  async function invalidateStock() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["inventory-balances"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory-movements"] }),
      queryClient.invalidateQueries({ queryKey: ["inventory-lots"] }),
    ]);
  }

  const entryMutation = useMutation({
    mutationFn: createInventoryEntry,
    onSuccess: async () => {
      resetMovementForm(movementProduct);
      setMovementsPage(1);
      await invalidateStock();
    },
  });
  const adjustmentMutation = useMutation({
    mutationFn: createInventoryAdjustment,
    onSuccess: async () => {
      setMovementsPage(1);
      await invalidateStock();
      setMovementForm((f) => ({
        ...f,
        reason: "",
        expiresAt: "",
        allowNegative: false,
      }));
      toast.success("Ajuste aplicado. El stock quedó en la cantidad indicada.");
    },
  });
  const wasteMutation = useMutation({
    mutationFn: createInventoryWaste,
    onSuccess: async () => {
      resetMovementForm(movementProduct);
      setMovementsPage(1);
      await invalidateStock();
    },
  });
  const openUnitMutation = useMutation({
    mutationFn: openInventoryUnit,
    onSuccess: async () => {
      setUnitActionConfirm(null);
      await invalidateStock();
      await queryClient.invalidateQueries({ queryKey: ["pos-catalog"] });
    },
  });

  const closeUnitMutation = useMutation({
    mutationFn: closeInventoryUnit,
    onSuccess: async () => {
      setUnitActionConfirm(null);
      await invalidateStock();
      await queryClient.invalidateQueries({ queryKey: ["pos-catalog"] });
    },
  });

  const movementPending =
    entryMutation.isPending || adjustmentMutation.isPending || wasteMutation.isPending;
  const movementError =
    entryMutation.error || adjustmentMutation.error || wasteMutation.error;

  function resetMovementForm(product: ProductDto | null) {
    setMovementForm({
      quantity: "",
      quantityChange: "",
      unitCost:
        product?.costPrice != null ? moneyToForm(product.costPrice) : "",
      reason: "",
      expiresAt: "",
      allowNegative: false,
      // Dual: lo habitual es cargar cuartas/unidades; kg es la excepción.
      asIntactUnits: Boolean(product?.dualMode),
      type: "WASTE",
    });
  }

  function unitAllowsDecimal(symbolOrCode: string, unitId?: string) {
    if (unitId) {
      const unit = units.find((u) => u.id === unitId);
      if (unit) return Boolean(unit.allowsDecimal);
    }
    const key = symbolOrCode.trim().toLowerCase();
    return key !== "u" && key !== "un" && key !== "ud" && key !== "unit";
  }

  function formatStockCell(
    balance: InventoryBalanceDto | undefined,
    symbol: string,
    unitId?: string,
  ) {
    if (!balance) return `0 ${symbol}`;
    const isKg = symbol.toLowerCase() === "kg";
    const maxDecimals = isKg ? 3 : 4;
    if (balance.dualMode) {
      return `${balance.intactUnits} u · ${formatQtyDisplay(balance.quantity, true, maxDecimals)} ${symbol}`;
    }
    const allowsDecimal = unitAllowsDecimal(symbol, unitId);
    return `${formatQtyDisplay(balance.quantity, allowsDecimal, maxDecimals)} ${symbol}`;
  }

  function formatMovementQty(value: number, product: ProductDto) {
    if (product.dualMode) {
      return `${formatQtyDisplay(value, true, 3)} kg`;
    }
    const symbol = product.baseUnit.symbol;
    const allowsDecimal = unitAllowsDecimal(symbol, product.baseUnitId);
    const maxDecimals = symbol.toLowerCase() === "kg" ? 3 : 4;
    return `${formatQtyDisplay(value, allowsDecimal, maxDecimals)} ${symbol}`;
  }

  const movementBalance = movementProduct
    ? balancesByProduct.get(movementProduct.id)
    : undefined;
  const movementUnitWeight = movementProduct?.unitWeight ?? 0;
  const movementAsUnits =
    Boolean(movementProduct?.dualMode) && movementForm.asIntactUnits;
  const movementQtySymbol = movementProduct
    ? movementProduct.dualMode
      ? "kg"
      : movementProduct.baseUnit.symbol
    : "";
  const movementQtyAllowsDecimal = movementAsUnits
    ? false
    : Boolean(movementProduct?.dualMode) ||
      (movementProduct
        ? unitAllowsDecimal(
            movementProduct.baseUnit.symbol,
            movementProduct.baseUnitId,
          )
        : true);
  const movementQtyMaxDecimals = movementAsUnits
    ? 0
    : movementQtySymbol.toLowerCase() === "kg"
      ? 3
      : 4;
  const movementQtyPlaceholder = movementAsUnits
    ? "Ej. 10"
    : movementQtyAllowsDecimal
      ? movementQtyMaxDecimals === 3
        ? "Ej. 0,250"
        : "Ej. 1,5"
      : "Ej. 10";
  const movementQtyParsed =
    movementMode === "adjustment"
      ? parseQtyInput(movementForm.quantityChange)
      : parseQtyInput(movementForm.quantity);
  const movementCurrentStock = currentStockForAdjustment(
    movementBalance,
    movementAsUnits,
  );
  const movementAdjustmentDelta =
    movementMode === "adjustment"
      ? movementAsUnits
        ? Math.round(movementQtyParsed) - Math.round(movementCurrentStock)
        : roundQty(movementQtyParsed - movementCurrentStock, 4)
      : 0;
  const movementPreviewKg =
    movementProduct?.dualMode && movementAsUnits && movementUnitWeight > 0
      ? Math.abs(movementQtyParsed) * movementUnitWeight
      : null;

  function adjustmentPrefill(
    product: ProductDto,
    balance: InventoryBalanceDto | undefined,
    asIntactUnits: boolean,
  ) {
    const current = currentStockForAdjustment(balance, asIntactUnits);
    if (asIntactUnits) return qtyToForm(current, false, 0);
    const symbol = product.dualMode ? "kg" : product.baseUnit.symbol;
    const allowsDecimal =
      product.dualMode || unitAllowsDecimal(symbol, product.baseUnitId);
    const maxDecimals = symbol.toLowerCase() === "kg" ? 3 : 4;
    return qtyToForm(current, allowsDecimal, maxDecimals);
  }

  function openProductModal() {
    setEditingProductId(null);
    setForm(emptyProductForm());
    setCategorySearch("");
    setCategoryMenuOpen(false);
    setFormError(null);
    createMutation.reset();
    updateMutation.reset();
    setProductModalOpen(true);
  }

  function openEditProduct(product: ProductDto) {
    const dual = product.dualMode;
    const kgUnit = units.find((u) => u.code === "KG");
    const unitAllowsDecimal = Boolean(
      units.find((u) => u.id === product.baseUnitId)?.allowsDecimal,
    );
    const qtyDecimal = dual || unitAllowsDecimal;
    const isKg = (product.baseUnit.symbol ?? "").toLowerCase() === "kg";
    const qtyDecimals = dual || isKg ? 3 : 4;

    setEditingProductId(product.id);
    setForm({
      brandId: product.brandId,
      categoryId: product.categoryId ?? "",
      baseUnitId: dual ? (kgUnit?.id ?? product.baseUnitId) : product.baseUnitId,
      name: product.name,
      description: product.description ?? "",
      barcode: product.barcode ?? "",
      costPrice:
        product.costPrice != null ? moneyToForm(product.costPrice) : "",
      salePrice: moneyToForm(product.salePrice),
      unitSalePrice:
        product.unitSalePrice != null ? moneyToForm(product.unitSalePrice) : "",
      minStock: qtyToForm(product.minStock, qtyDecimal, qtyDecimals),
      initialStock: "",
      initialIntactUnits: "",
      initialExpiresAt: "",
      dualMode: dual,
      unitWeight:
        product.unitWeight != null
          ? qtyToForm(product.unitWeight, true, 3)
          : "",
      trackExpiry: product.trackExpiry,
    });
    setCategorySearch(product.category?.name ?? "");
    setCategoryMenuOpen(false);
    setFormError(null);
    createMutation.reset();
    updateMutation.reset();
    setDetailProduct(null);
    setProductModalOpen(true);
  }

  function closeProductModal() {
    const resumeId = editingProductId;
    setProductModalOpen(false);
    setCategoryModalOpen(false);
    setCategoryMenuOpen(false);
    setEditingProductId(null);
    setForm(emptyProductForm());
    setCategorySearch("");
    setFormError(null);
    createMutation.reset();
    updateMutation.reset();
    if (resumeId) {
      const product = (productsQuery.data?.data ?? []).find((p) => p.id === resumeId);
      if (product) setDetailProduct(product);
    }
  }

  function openMovement(product: ProductDto) {
    const defaultMode: MovementMode = canCreateInventory
      ? "entry"
      : canAuthorizeInventory
        ? "adjustment"
        : "entry";
    const asIntactUnits = Boolean(product.dualMode);
    const balance = balancesByProduct.get(product.id);
    setMovementProduct(product);
    setMovementMode(defaultMode);
    setMovementsPage(1);
    resetMovementForm(product);
    if (defaultMode === "adjustment") {
      setMovementForm((f) => ({
        ...f,
        asIntactUnits,
        quantityChange: adjustmentPrefill(product, balance, asIntactUnits),
      }));
    }
    entryMutation.reset();
    adjustmentMutation.reset();
    wasteMutation.reset();
  }

  function closeMovement() {
    setMovementProduct(null);
    setMovementsPage(1);
    resetMovementForm(null);
    entryMutation.reset();
    adjustmentMutation.reset();
    wasteMutation.reset();
  }

  function submitMovement(event: React.FormEvent) {
    event.preventDefault();
    if (!movementProduct) return;
    const asIntactUnits = movementProduct.dualMode
      ? movementForm.asIntactUnits
      : false;

    if (movementMode === "entry") {
      const quantity = parseQtyInput(movementForm.quantity);
      if (!(quantity > 0)) return;
      if (asIntactUnits && !Number.isInteger(quantity)) return;
      entryMutation.mutate({
        productId: movementProduct.id,
        quantity,
        unitCost: movementForm.unitCost
          ? parseMoneyInput(movementForm.unitCost)
          : undefined,
        reason: movementForm.reason,
        expiresAt:
          asIntactUnits || !movementForm.expiresAt
            ? null
            : new Date(movementForm.expiresAt),
        type: "OPENING",
        asIntactUnits,
      });
    }
    if (movementMode === "adjustment") {
      const target = parseQtyInput(movementForm.quantityChange);
      if (target < 0) {
        toast.error("La cantidad final no puede ser negativa.");
        return;
      }
      if (asIntactUnits && !Number.isInteger(target)) return;
      const current = currentStockForAdjustment(movementBalance, asIntactUnits);
      const quantityChange = asIntactUnits
        ? Math.round(target) - Math.round(current)
        : roundQty(target - current, 4);
      if (quantityChange === 0) {
        toast.info("El stock ya coincide con esa cantidad.");
        return;
      }
      adjustmentMutation.mutate({
        productId: movementProduct.id,
        quantityChange,
        reason: movementForm.reason,
        allowNegative: false,
        unitCost: movementForm.unitCost
          ? parseMoneyInput(movementForm.unitCost)
          : undefined,
        expiresAt:
          asIntactUnits || !movementForm.expiresAt
            ? null
            : new Date(movementForm.expiresAt),
        asIntactUnits,
      });
    }
    if (movementMode === "waste") {
      const quantity = parseQtyInput(movementForm.quantity);
      if (!(quantity > 0)) return;
      if (asIntactUnits && !Number.isInteger(quantity)) return;
      wasteMutation.mutate({
        productId: movementProduct.id,
        quantity,
        reason: movementForm.reason,
        allowNegative: movementForm.allowNegative,
        type: movementForm.type,
        asIntactUnits,
      });
    }
  }

  function submitProduct(event: React.FormEvent) {
    event.preventDefault();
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
    if (canSeeCost && !form.costPrice.trim()) {
      setFormError("Indicá el costo del producto.");
      return;
    }

    if (isEditing && editingProductId) {
      const input: UpdateProductInput = {
        brandId: form.brandId,
        categoryId: form.categoryId || null,
        baseUnitId: form.baseUnitId,
        name: form.name,
        description: form.description || null,
        barcode: form.barcode || null,
        salePrice: parseMoneyInput(form.salePrice),
        unitSalePrice: form.dualMode ? parseMoneyInput(form.unitSalePrice) : null,
        minStock: parseQtyInput(form.minStock),
        dualMode: form.dualMode,
        unitWeight: form.dualMode ? parseQtyInput(form.unitWeight) : null,
        trackExpiry: form.trackExpiry,
      };
      if (canSeeCost) {
        input.costPrice = parseMoneyInput(form.costPrice);
      }
      updateMutation.mutate({ id: editingProductId, input });
      return;
    }

    createMutation.mutate({
      brandId: form.brandId,
      categoryId: form.categoryId || null,
      baseUnitId: form.baseUnitId,
      name: form.name,
      description: form.description || null,
      barcode: form.barcode || null,
      costPrice: parseMoneyInput(form.costPrice),
      salePrice: parseMoneyInput(form.salePrice),
      unitSalePrice: form.dualMode ? parseMoneyInput(form.unitSalePrice) : null,
      minStock: parseQtyInput(form.minStock),
      initialStock: parseQtyInput(form.initialStock),
      initialIntactUnits: form.dualMode
        ? parseQtyInput(form.initialIntactUnits)
        : undefined,
      initialExpiresAt: form.initialExpiresAt
        ? new Date(form.initialExpiresAt)
        : null,
      dualMode: form.dualMode,
      unitWeight: form.dualMode ? parseQtyInput(form.unitWeight) : null,
      trackExpiry: form.trackExpiry,
    });
  }

  function onQtyChange(
    field: "minStock" | "initialStock" | "initialIntactUnits" | "unitWeight",
    raw: string,
    allowsDecimal: boolean,
    maxDecimals = 4,
  ) {
    setForm((f) => ({
      ...f,
      [field]: formatQtyTyping(raw, allowsDecimal, maxDecimals),
    }));
  }

  function openCreateCategory() {
    if (!form.brandId) return;
    setNewCategoryName(categorySearch.trim());
    setCategoryModalOpen(true);
    setCategoryMenuOpen(false);
  }

  function submitCategory(event: React.FormEvent) {
    event.preventDefault();
    if (!form.brandId) return;
    categoryMutation.mutate({
      brandId: form.brandId,
      name: newCategoryName.trim(),
    });
  }

  function renderProductPrice(product: ProductDto) {
    if (product.dualMode) {
      return (
        <div>
          <div>${moneyAr(product.salePrice)}/kg</div>
          {product.unitSalePrice != null && (
            <div className="text-xs text-muted-foreground">
              ${moneyAr(product.unitSalePrice)}/cuarta
            </div>
          )}
        </div>
      );
    }
    return `$${moneyAr(product.salePrice)}`;
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col gap-3 overflow-hidden">
      <header className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
            Productos
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Catálogo, stock y movimientos desde cada producto.
          </p>
        </div>
        {canCreate && (
          <Button type="button" className="w-full sm:w-auto" onClick={openProductModal}>
            Nuevo producto
          </Button>
        )}
      </header>

      {productsQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {productsQuery.error instanceof ApiClientError
            ? productsQuery.error.message
            : "No se pudieron cargar los productos."}
        </div>
      )}

      <div className="shrink-0 space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-3">
          <select
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm sm:w-auto sm:min-w-[160px]"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
          >
            <option value="">Todas las marcas</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <div className="flex min-w-0 flex-1 gap-2">
            <input
              className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"
              placeholder="Buscar nombre, SKU o código"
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
            <div className="space-y-1 text-sm">
              <span className="text-muted-foreground">Precio venta</span>
              <div className="flex gap-2">
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Mín"
                  value={priceMin}
                  onChange={(e) => setPriceMin(e.target.value)}
                />
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Máx"
                  value={priceMax}
                  onChange={(e) => setPriceMax(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1 text-sm">
              <span className="text-muted-foreground">Stock</span>
              <div className="flex gap-2">
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  type="number"
                  step="0.0001"
                  placeholder="Mín"
                  value={stockMin}
                  onChange={(e) => setStockMin(e.target.value)}
                  disabled={!canViewInventory}
                />
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  type="number"
                  step="0.0001"
                  placeholder="Máx"
                  value={stockMax}
                  onChange={(e) => setStockMax(e.target.value)}
                  disabled={!canViewInventory}
                />
              </div>
            </div>
            <div className="flex items-end">
              <Button type="button" variant="outline" className="w-full" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 md:hidden">
          <label className="sr-only" htmlFor="products-sort">
            Ordenar
          </label>
          <select
            id="products-sort"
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
            <option value="salePrice:asc">Precio ↑</option>
            <option value="salePrice:desc">Precio ↓</option>
            <option value="brand:asc">Marca A–Z</option>
            <option value="brand:desc">Marca Z–A</option>
            {canViewInventory && <option value="stock:asc">Stock ↑</option>}
            {canViewInventory && <option value="stock:desc">Stock ↓</option>}
          </select>
        </div>
      </div>

      {/* Lista móvil */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:hidden">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
          {productsBooting && <SkeletonLines rows={5} />}
          {!productsBooting && pagedProducts.length === 0 && (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
              No hay productos con esos criterios.
            </p>
          )}
          {pagedProducts.map((product) => {
            const balance = balancesByProduct.get(product.id);
            return (
              <button
                key={product.id}
                type="button"
                className="w-full rounded-xl border border-border bg-card p-3.5 text-left shadow-sm transition-colors active:bg-muted/50"
                onClick={() => setDetailProduct(product)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{product.name}</p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {product.brand.name}
                      {product.category?.name ? ` · ${product.category.name}` : ""}
                    </p>
                  </div>
                  {statusFilter !== "active" && (
                    <span
                      className={cn(
                        "shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium",
                        product.isActive
                          ? "bg-accent/15 text-accent"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {product.isActive ? "Activo" : "Inactivo"}
                    </span>
                  )}
                </div>
                <div className="mt-3 flex items-end justify-between gap-3 text-sm">
                  <div className="min-w-0">{renderProductPrice(product)}</div>
                  {canViewInventory && (
                    <div className="shrink-0 text-right text-xs text-muted-foreground">
                      {formatStockCell(
                        balance,
                        product.baseUnit.symbol,
                        product.baseUnitId,
                      )}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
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

      {/* Tabla escritorio */}
      <section className="hidden min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:flex">
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-muted/90 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
              <tr>
                <th className="px-4 py-2.5 font-medium">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 hover:text-foreground"
                    onClick={() => toggleSort("name")}
                  >
                    Producto
                    <SortIcon column="name" />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-medium">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 hover:text-foreground"
                    onClick={() => toggleSort("brand")}
                  >
                    Marca
                    <SortIcon column="brand" />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-medium">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 hover:text-foreground"
                    onClick={() => toggleSort("salePrice")}
                  >
                    Precio
                    <SortIcon column="salePrice" />
                  </button>
                </th>
                {canViewInventory && (
                  <th className="px-4 py-2.5 font-medium">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 hover:text-foreground"
                      onClick={() => toggleSort("stock")}
                    >
                      Stock
                      <SortIcon column="stock" />
                    </button>
                  </th>
                )}
                {statusFilter !== "active" && (
                  <th className="px-4 py-2.5 font-medium">Estado</th>
                )}
              </tr>
            </thead>
            <tbody
              className={
                productsQuery.isFetching && !productsBooting
                  ? "opacity-70 transition-opacity"
                  : undefined
              }
            >
              {productsBooting && (
                <SkeletonTableRows
                  rows={8}
                  cols={
                    3 +
                    (canViewInventory ? 1 : 0) +
                    (statusFilter !== "active" ? 1 : 0)
                  }
                />
              )}
              {!productsBooting &&
                pagedProducts.map((product) => {
                  const balance = balancesByProduct.get(product.id);
                  return (
                    <tr
                      key={product.id}
                      className="cursor-pointer border-t border-border transition-colors hover:bg-muted/40"
                      onClick={() => setDetailProduct(product)}
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium">{product.name}</div>
                        {product.category?.name && (
                          <div className="text-xs text-muted-foreground">
                            {product.category.name}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">{product.brand.name}</td>
                      <td className="px-4 py-3">{renderProductPrice(product)}</td>
                      {canViewInventory && (
                        <td className="px-4 py-3 text-sm">
                          {formatStockCell(
                            balance,
                            product.baseUnit.symbol,
                            product.baseUnitId,
                          )}
                        </td>
                      )}
                      {statusFilter !== "active" && (
                        <td className="px-4 py-3">
                          {product.isActive ? "Activo" : "Inactivo"}
                        </td>
                      )}
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {!productsBooting && filteredProducts.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              No hay productos con esos criterios.
            </p>
          )}
        </div>

        {totalCount > 0 && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
            <p className="text-muted-foreground">
              {totalCount} producto
              {totalCount === 1 ? "" : "s"}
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

      {/* Modal detalle */}
      <Modal
        open={Boolean(detailProduct)}
        onClose={() => {
          setUnitActionConfirm(null);
          setDetailProduct(null);
        }}
        title={detailProduct?.name ?? "Producto"}
        size="2xl"
        headerExtra={
          detailProduct ? (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
                  detailProduct.isActive
                    ? "bg-accent/15 text-accent"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {detailProduct.isActive ? "Activo" : "Inactivo"}
              </span>
              {detailProduct.dualMode && (
                <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                  Modo dual
                </span>
              )}
              <span className="text-sm text-muted-foreground">
                {detailProduct.brand.name}
                {detailProduct.category?.name
                  ? ` · ${detailProduct.category.name}`
                  : ""}
              </span>
            </div>
          ) : undefined
        }
        footer={
          detailProduct ? (
            <div className="space-y-2">
              {(openUnitMutation.isError ||
                closeUnitMutation.isError ||
                toggleMutation.isError) && (
                <p className="text-sm text-destructive">
                  {(openUnitMutation.error ||
                    closeUnitMutation.error ||
                    toggleMutation.error) instanceof ApiClientError
                    ? (
                        (openUnitMutation.error ||
                          closeUnitMutation.error ||
                          toggleMutation.error) as ApiClientError
                      ).message
                    : "No se pudo completar la acción"}
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  onClick={() => {
                    setStatusConfirm(null);
                    setDetailProduct(null);
                    toggleMutation.reset();
                  }}
                >
                  Cerrar
                </Button>
                {canEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      "w-full sm:w-auto",
                      detailProduct.isActive &&
                        "border-destructive/40 text-destructive hover:bg-destructive/10",
                    )}
                    disabled={toggleMutation.isPending}
                    onClick={() => {
                      toggleMutation.reset();
                      setStatusConfirm(
                        detailProduct.isActive ? "deactivate" : "activate",
                      );
                    }}
                  >
                    {toggleMutation.isPending
                      ? "Guardando…"
                      : detailProduct.isActive
                        ? "Desactivar"
                        : "Activar"}
                  </Button>
                )}
                {canMoveStock && detailProduct.isActive && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full sm:w-auto"
                    onClick={() => {
                      const product = detailProduct;
                      setDetailProduct(null);
                      openMovement(product);
                    }}
                  >
                    Movimiento
                  </Button>
                )}
                {canCreateInventory &&
                  detailProduct.isActive &&
                  detailProduct.dualMode &&
                  detailProduct.unitWeight != null &&
                  detailProduct.unitWeight > 0 &&
                  (balancesByProduct.get(detailProduct.id)?.quantity ?? 0) >=
                    detailProduct.unitWeight && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full sm:w-auto"
                      disabled={
                        openUnitMutation.isPending || closeUnitMutation.isPending
                      }
                      onClick={() => {
                        openUnitMutation.reset();
                        closeUnitMutation.reset();
                        setUnitActionConfirm("close");
                      }}
                    >
                      Revertir apertura
                    </Button>
                  )}
                {canCreateInventory &&
                  detailProduct.isActive &&
                  detailProduct.dualMode &&
                  (balancesByProduct.get(detailProduct.id)?.intactUnits ?? 0) > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full sm:w-auto"
                      disabled={
                        openUnitMutation.isPending || closeUnitMutation.isPending
                      }
                      onClick={() => {
                        openUnitMutation.reset();
                        closeUnitMutation.reset();
                        setUnitActionConfirm("open");
                      }}
                    >
                      Abrir cuarta
                    </Button>
                  )}
                {canEdit && (
                  <Button
                    type="button"
                    className="w-full sm:w-auto"
                    onClick={() => openEditProduct(detailProduct)}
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
        {detailProduct && (
          <div className="space-y-6 sm:space-y-7">
            <DetailSection title="Identificación">
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <DetailField label="Marca">{detailProduct.brand.name}</DetailField>
                <DetailField label="Categoría">
                  {detailProduct.category?.name ?? "Sin categoría"}
                </DetailField>
                <DetailField label="Unidad base">
                  {detailProduct.baseUnit.name} ({detailProduct.baseUnit.symbol})
                </DetailField>
                <DetailField label="SKU">{detailProduct.sku ?? "—"}</DetailField>
                <DetailField label="Código de barras" className="sm:col-span-1 lg:col-span-2">
                  {detailProduct.barcode ?? "—"}
                </DetailField>
                {detailProduct.description ? (
                  <DetailField label="Descripción" className="sm:col-span-2 lg:col-span-3">
                    {detailProduct.description}
                  </DetailField>
                ) : null}
              </div>
            </DetailSection>

            <DetailSection title="Precios">
              <div
                className={cn(
                  "grid gap-2.5",
                  detailProduct.dualMode
                    ? canSeeCost
                      ? "sm:grid-cols-2 lg:grid-cols-4"
                      : "sm:grid-cols-2"
                    : canSeeCost
                      ? "sm:grid-cols-3"
                      : "sm:grid-cols-1",
                )}
              >
                <DetailField
                  label={detailProduct.dualMode ? "Precio por kg" : "Precio de venta"}
                >
                  <span className="font-display text-base text-primary">
                    ${moneyAr(detailProduct.salePrice)}
                  </span>
                  {detailProduct.dualMode ? (
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      /kg
                    </span>
                  ) : null}
                </DetailField>
                {detailProduct.dualMode && (
                  <DetailField label="Precio por cuarta">
                    <span className="font-display text-base text-primary">
                      {detailProduct.unitSalePrice != null
                        ? `$${moneyAr(detailProduct.unitSalePrice)}`
                        : "—"}
                    </span>
                    {detailProduct.unitSalePrice != null ? (
                      <span className="ml-1 text-xs font-normal text-muted-foreground">
                        /cuarta
                      </span>
                    ) : null}
                  </DetailField>
                )}
                {canSeeCost && (
                  <DetailField label={detailProduct.dualMode ? "Costo (kg)" : "Costo"}>
                    {detailProduct.costPrice !== undefined
                      ? `$${moneyAr(detailProduct.costPrice)}`
                      : "—"}
                  </DetailField>
                )}
                {canSeeCost && (
                  <DetailField label="Margen">
                    {detailProduct.marginPercent != null
                      ? `${detailProduct.marginPercent}%`
                      : "—"}
                  </DetailField>
                )}
              </div>
            </DetailSection>

            <DetailSection title="Inventario">
              {(() => {
                const balance = balancesByProduct.get(detailProduct.id);
                const symbol = detailProduct.baseUnit.symbol;
                if (detailProduct.dualMode) {
                  return (
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                      {canViewInventory && (
                        <>
                          <DetailField label="Unidades intactas">
                            <span className="font-display text-base">
                              {balance?.intactUnits ?? 0}
                            </span>
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              u
                            </span>
                          </DetailField>
                          <DetailField label="Stock abierto">
                            <span className="font-display text-base">
                              {formatQtyDisplay(balance?.quantity ?? 0, true, 3)}
                            </span>
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              {symbol}
                            </span>
                          </DetailField>
                        </>
                      )}
                      <DetailField label="Peso por unidad">
                        {detailProduct.unitWeight != null
                          ? `${formatQtyDisplay(detailProduct.unitWeight, true, 3)} ${symbol}`
                          : "—"}
                      </DetailField>
                      <DetailField label={`Stock mínimo (${symbol})`}>
                        {formatQtyDisplay(detailProduct.minStock, true, 3)}
                      </DetailField>
                    </div>
                  );
                }
                return (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {canViewInventory && (
                      <DetailField label="Stock actual">
                        <span className="font-display text-base">
                          {formatQtyDisplay(
                            balance?.quantity ?? 0,
                            Boolean(
                              units.find((u) => u.id === detailProduct.baseUnitId)
                                ?.allowsDecimal,
                            ) || symbol.toLowerCase() === "kg",
                            symbol.toLowerCase() === "kg" ? 3 : 4,
                          )}
                        </span>
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          {symbol}
                        </span>
                      </DetailField>
                    )}
                    <DetailField label={`Stock mínimo (${symbol})`}>
                      {formatQtyDisplay(
                        detailProduct.minStock,
                        Boolean(
                          units.find((u) => u.id === detailProduct.baseUnitId)
                            ?.allowsDecimal,
                        ) || symbol.toLowerCase() === "kg",
                        symbol.toLowerCase() === "kg" ? 3 : 4,
                      )}
                    </DetailField>
                  </div>
                );
              })()}
            </DetailSection>

            <DetailSection title="Configuración">
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <DetailField label="Estado">
                  {detailProduct.isActive ? "Activo" : "Inactivo"}
                </DetailField>
                <DetailField label="Vencimientos">
                  {detailProduct.trackExpiry ? "Controlados" : "Sin control"}
                </DetailField>
                <DetailField label="Modalidad de venta">
                  {detailProduct.dualMode
                    ? "Por cuarta o por peso"
                    : `Por ${detailProduct.baseUnit.symbol}`}
                </DetailField>
              </div>
            </DetailSection>
          </div>
        )}
      </Modal>

      {/* Confirmación activar / desactivar */}
      <Modal
        open={Boolean(detailProduct && statusConfirm)}
        onClose={() => {
          if (toggleMutation.isPending) return;
          setStatusConfirm(null);
          toggleMutation.reset();
        }}
        title={statusConfirm === "activate" ? "Activar producto" : "Desactivar producto"}
        size="md"
        nested
        footer={
          detailProduct && statusConfirm ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={toggleMutation.isPending}
                onClick={() => {
                  setStatusConfirm(null);
                  toggleMutation.reset();
                }}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                className={cn(
                  "w-full sm:w-auto",
                  statusConfirm === "deactivate" &&
                    "border border-destructive/40 bg-transparent text-destructive hover:bg-destructive/10",
                )}
                variant={statusConfirm === "deactivate" ? "outline" : "default"}
                disabled={toggleMutation.isPending}
                onClick={() =>
                  toggleMutation.mutate({
                    id: detailProduct.id,
                    isActive: statusConfirm === "activate",
                  })
                }
              >
                {toggleMutation.isPending
                  ? "Guardando…"
                  : statusConfirm === "activate"
                    ? "Sí, activar"
                    : "Sí, desactivar"}
              </Button>
            </div>
          ) : undefined
        }
      >
        {detailProduct && statusConfirm && (
          <div className="space-y-4 text-sm">
            {statusConfirm === "deactivate" ? (
              <>
                <p>
                  Vas a desactivar{" "}
                  <span className="font-medium">{detailProduct.name}</span>.
                </p>
                <ul className="list-disc space-y-1.5 rounded-lg border border-border bg-muted/40 px-5 py-3 text-muted-foreground">
                  <li>No se va a poder vender ni comprar.</li>
                  <li>Si es un sándwich, también se desactiva su receta.</li>
                  <li>El stock no se borra; queda guardado.</li>
                  {(() => {
                    const bal = balancesByProduct.get(detailProduct.id);
                    const qty = bal?.quantity ?? 0;
                    const intact = bal?.intactUnits ?? 0;
                    if (qty <= 0 && intact <= 0) return null;
                    return (
                      <li className="font-medium text-foreground">
                        Todavía tiene stock
                        {intact > 0 ? `: ${intact} u intactas` : ""}
                        {qty > 0
                          ? `${intact > 0 ? " y" : ":"} ${formatQtyDisplay(
                              qty,
                              true,
                              detailProduct.baseUnit.symbol.toLowerCase() === "kg"
                                ? 3
                                : 4,
                            )} ${detailProduct.baseUnit.symbol}`
                          : ""}
                        .
                      </li>
                    );
                  })()}
                </ul>
              </>
            ) : (
              <p>
                Vas a volver a activar{" "}
                <span className="font-medium">{detailProduct.name}</span>. Aparecerá
                de nuevo en ventas y compras.
              </p>
            )}
            {toggleMutation.isError && (
              <p className="text-sm text-destructive">
                {toggleMutation.error instanceof ApiClientError
                  ? toggleMutation.error.message
                  : "No se pudo cambiar el estado del producto"}
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* Confirmación abrir / revertir cuarta */}
      <Modal
        open={Boolean(detailProduct && unitActionConfirm)}
        onClose={() => {
          if (openUnitMutation.isPending || closeUnitMutation.isPending) return;
          setUnitActionConfirm(null);
          openUnitMutation.reset();
          closeUnitMutation.reset();
        }}
        title={
          unitActionConfirm === "close" ? "Revertir apertura" : "Abrir cuarta"
        }
        size="md"
        nested
      >
        {detailProduct && unitActionConfirm && (
          <div className="space-y-4 text-sm">
            {unitActionConfirm === "open" ? (
              <>
                <p>
                  Vas a abrir <span className="font-medium">1 cuarta</span> de{" "}
                  <span className="font-medium">{detailProduct.name}</span>.
                </p>
                <div className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-sm">
                  <p className="text-muted-foreground">Esto moverá</p>
                  <p className="mt-1 font-medium">
                    1 unidad intacta →{" "}
                    {detailProduct.unitWeight != null
                      ? formatQtyDisplay(detailProduct.unitWeight, true, 3)
                      : "—"}{" "}
                    {detailProduct.baseUnit.symbol} abiertos
                  </p>
                </div>
                <p className="text-muted-foreground">
                  Si te equivocás, después podés usar{" "}
                  <span className="font-medium text-foreground">
                    Revertir apertura
                  </span>{" "}
                  mientras haya kg abiertos suficientes.
                </p>
              </>
            ) : (
              <>
                <p>
                  Vas a revertir <span className="font-medium">1 apertura</span>{" "}
                  de <span className="font-medium">{detailProduct.name}</span>.
                </p>
                <div className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-sm">
                  <p className="text-muted-foreground">Esto devolverá</p>
                  <p className="mt-1 font-medium">
                    {detailProduct.unitWeight != null
                      ? formatQtyDisplay(detailProduct.unitWeight, true, 3)
                      : "—"}{" "}
                    {detailProduct.baseUnit.symbol} abiertos → 1 unidad intacta
                  </p>
                </div>
                <p className="text-muted-foreground">
                  Solo funciona si todavía hay al menos el peso de una cuarta en
                  stock abierto (sin vender).
                </p>
              </>
            )}

            {(openUnitMutation.isError || closeUnitMutation.isError) && (
              <p className="text-sm text-destructive">
                {(openUnitMutation.error || closeUnitMutation.error) instanceof
                ApiClientError
                  ? (
                      (openUnitMutation.error ||
                        closeUnitMutation.error) as ApiClientError
                    ).message
                  : "No se pudo completar la acción"}
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={openUnitMutation.isPending || closeUnitMutation.isPending}
                onClick={() => {
                  setUnitActionConfirm(null);
                  openUnitMutation.reset();
                  closeUnitMutation.reset();
                }}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                className="w-full sm:w-auto"
                disabled={openUnitMutation.isPending || closeUnitMutation.isPending}
                onClick={() => {
                  if (unitActionConfirm === "open") {
                    openUnitMutation.mutate({
                      productId: detailProduct.id,
                      units: 1,
                    });
                    return;
                  }
                  closeUnitMutation.mutate({
                    productId: detailProduct.id,
                    units: 1,
                  });
                }}
              >
                {openUnitMutation.isPending || closeUnitMutation.isPending
                  ? "Confirmando…"
                  : unitActionConfirm === "close"
                    ? "Sí, revertir"
                    : "Sí, abrir"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal alta / edición de producto */}
      <Modal
        open={productModalOpen}
        onClose={closeProductModal}
        title={isEditing ? "Editar producto" : "Nuevo producto"}
        size="xl"
        headerExtra={
          <button
            type="button"
            role="switch"
            aria-checked={form.dualMode}
            aria-disabled={dualLockOff}
            title={
              dualLockOff
                ? "Abrí o vendé las unidades intactas antes de desactivar el modo dual"
                : undefined
            }
            onClick={() => {
              if (dualLockOff) return;
              const dualMode = !form.dualMode;
              const kgUnit = units.find((u) => u.code === "KG");
              setForm((f) => ({
                ...f,
                dualMode,
                baseUnitId: dualMode ? (kgUnit?.id ?? f.baseUnitId) : f.baseUnitId,
                unitWeight: dualMode ? f.unitWeight : "",
                unitSalePrice: dualMode ? f.unitSalePrice : "",
                initialIntactUnits: dualMode && !isEditing ? f.initialIntactUnits : "",
                minStock: isEditing ? f.minStock : "",
                initialStock: dualMode && !isEditing ? f.initialStock : "",
              }));
            }}
            className={cn(
              "group inline-flex items-center gap-2.5 rounded-full border px-2.5 py-1 transition-all duration-200",
              form.dualMode
                ? "border-primary/30 bg-primary/10"
                : "border-border bg-muted/40 hover:bg-muted/70",
              dualLockOff && "cursor-not-allowed opacity-70",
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
      >
        <form className="space-y-4" onSubmit={submitProduct}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Marca *</span>
              <select
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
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
              <label className="block space-y-1 text-sm">
                <span className="text-muted-foreground">Categoría</span>
                <input
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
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
                      selectedCategory ? categoryLabel(selectedCategory) : categorySearch,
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
                <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-border bg-card shadow-lg">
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
                      onClick={openCreateCategory}
                    >
                      Crear categoría “{categorySearch.trim()}”
                    </button>
                  )}
                </div>
              )}
            </div>

            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Unidad base *</span>
              <select
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-70"
                required
                disabled={form.dualMode}
                value={form.baseUnitId}
                onChange={(e) => {
                  const baseUnitId = e.target.value;
                  setForm((f) => ({
                    ...f,
                    baseUnitId,
                    minStock: "",
                    initialStock: "",
                  }));
                }}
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
                  En modo dual la base es siempre kilogramo (las cuartas son unidades de ese
                  peso).
                </span>
              )}
            </label>
          </div>

          <div
            className={cn(
              "grid transition-[grid-template-rows,opacity] duration-300 ease-out",
              form.dualMode ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
            )}
          >
            <div className="overflow-hidden">
              <div
                className={cn(
                  "grid gap-3 rounded-xl border border-primary/15 bg-gradient-to-br from-primary/[0.06] to-transparent p-3",
                  isEditing ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-4",
                )}
              >
                <label className="block space-y-1 text-sm">
                  <span className="text-muted-foreground">Peso por unidad (kg) *</span>
                  <input
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    inputMode="decimal"
                    required={form.dualMode}
                    value={form.unitWeight}
                    onChange={(e) =>
                      onQtyChange("unitWeight", e.target.value, true, 3)
                    }
                    placeholder="0,250"
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span className="text-muted-foreground">Stock mínimo (kg)</span>
                  <input
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    inputMode="decimal"
                    value={form.minStock}
                    onChange={(e) =>
                      onQtyChange("minStock", e.target.value, true, 3)
                    }
                    placeholder="0,500"
                  />
                </label>
                {!isEditing && (
                  <>
                    <label className="block space-y-1 text-sm">
                      <span className="text-muted-foreground">Unidades intactas</span>
                      <input
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                        inputMode="numeric"
                        value={form.initialIntactUnits}
                        onChange={(e) =>
                          onQtyChange("initialIntactUnits", e.target.value, false)
                        }
                        placeholder="10"
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="text-muted-foreground">Kilos ya abiertos</span>
                      <input
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                        inputMode="decimal"
                        value={form.initialStock}
                        onChange={(e) =>
                          onQtyChange("initialStock", e.target.value, true, 3)
                        }
                        placeholder="0,150"
                      />
                    </label>
                  </>
                )}
              </div>
              {isEditing && form.dualMode && (
                <p className="mt-2 text-xs text-muted-foreground">
                  El stock (unidades intactas y kg abiertos) se gestiona desde Movimiento.
                </p>
              )}
              {dualLockOff && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Hay unidades intactas: no podés desactivar el modo dual hasta abrirlas o
                  venderlas.
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block space-y-1 text-sm md:col-span-2">
              <span className="text-muted-foreground">Nombre *</span>
              <input
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Código de barras</span>
              <input
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={form.barcode}
                onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
              />
            </label>

            {(canSeeCost || !isEditing) && (
              <label className="block space-y-1 text-sm">
                <span className="text-muted-foreground">
                  {form.dualMode ? "Costo (kg) *" : "Costo *"}
                </span>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
                    $
                  </span>
                  <input
                    className="h-10 w-full rounded-md border border-input bg-background pl-7 pr-3 text-sm"
                    inputMode="numeric"
                    required={canSeeCost || !isEditing}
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
            )}
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">
                {form.dualMode ? "Precio por kg *" : "Precio venta *"}
              </span>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
                  $
                </span>
                <input
                  className="h-10 w-full rounded-md border border-input bg-background pl-7 pr-3 text-sm"
                  inputMode="numeric"
                  required
                  value={form.salePrice}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, salePrice: formatMoneyTyping(e.target.value) }))
                  }
                  placeholder="0,00"
                />
              </div>
            </label>

            {form.dualMode ? (
              <>
                <label className="block space-y-1 text-sm">
                  <span className="text-muted-foreground">Precio por cuarta *</span>
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
                      $
                    </span>
                    <input
                      className="h-10 w-full rounded-md border border-input bg-background pl-7 pr-3 text-sm"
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
                <label className="block space-y-1 text-sm md:col-span-3">
                  <span className="text-muted-foreground">Descripción</span>
                  <input
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={form.description}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, description: e.target.value }))
                    }
                    placeholder="Opcional"
                  />
                </label>
              </>
            ) : (
              <>
                <label className="block space-y-1 text-sm">
                  <span className="text-muted-foreground">
                    Stock mínimo{qtySymbol ? ` (${qtySymbol})` : ""}
                  </span>
                  <input
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    inputMode={qtyAllowsDecimal ? "decimal" : "numeric"}
                    value={form.minStock}
                    onChange={(e) =>
                      onQtyChange("minStock", e.target.value, qtyAllowsDecimal)
                    }
                    placeholder={qtyAllowsDecimal ? "0,000" : "0"}
                    disabled={!form.baseUnitId}
                  />
                </label>
                {!isEditing && (
                  <label className="block space-y-1 text-sm">
                    <span className="text-muted-foreground">
                      Stock inicial{qtySymbol ? ` (${qtySymbol})` : ""}
                    </span>
                    <input
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      inputMode={qtyAllowsDecimal ? "decimal" : "numeric"}
                      value={form.initialStock}
                      onChange={(e) =>
                        onQtyChange(
                          "initialStock",
                          e.target.value,
                          qtyAllowsDecimal,
                          (qtySymbol ?? "").toLowerCase() === "kg" ? 3 : 4,
                        )
                      }
                      placeholder={qtyAllowsDecimal ? "0,300" : "0"}
                      disabled={!form.baseUnitId}
                    />
                  </label>
                )}
                <label
                  className={cn(
                    "block space-y-1 text-sm",
                    isEditing ? "md:col-span-2" : "md:col-span-2",
                  )}
                >
                  <span className="text-muted-foreground">Descripción</span>
                  <textarea
                    className="min-h-10 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm"
                    rows={2}
                    value={form.description}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, description: e.target.value }))
                    }
                    placeholder="Opcional"
                  />
                </label>
                {isEditing && (
                  <p className="text-xs text-muted-foreground md:col-span-3">
                    El stock se gestiona desde el modal de Movimiento.
                  </p>
                )}
              </>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.trackExpiry}
              onChange={(e) => setForm((f) => ({ ...f, trackExpiry: e.target.checked }))}
            />
            Controlar vencimientos por lote
          </label>

          {!isEditing && form.trackExpiry && parseQtyInput(form.initialStock) > 0 && (
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Vencimiento del stock inicial</span>
              <input
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                type="date"
                value={form.initialExpiresAt}
                onChange={(e) =>
                  setForm((f) => ({ ...f, initialExpiresAt: e.target.value }))
                }
              />
            </label>
          )}

          {(formError || productSaveError) && (
            <p className="text-sm text-destructive">
              {formError ??
                (productSaveError instanceof ApiClientError
                  ? productSaveError.message
                  : isEditing
                    ? "No se pudo actualizar el producto"
                    : "No se pudo crear el producto")}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={closeProductModal}
            >
              Cancelar
            </Button>
            <Button type="submit" className="w-full sm:w-auto" disabled={productSavePending}>
              {productSavePending
                ? "Guardando…"
                : isEditing
                  ? "Guardar cambios"
                  : "Guardar producto"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Mini modal categoría */}
      <Modal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        title="Nueva categoría"
        description="Se asociará a la marca elegida en el producto."
        size="md"
        nested
      >
        <form className="space-y-3" onSubmit={submitCategory}>
          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">Nombre *</span>
            <input
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              required
              minLength={2}
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
            />
          </label>
          {categoryMutation.isError && (
            <p className="text-sm text-destructive">
              {categoryMutation.error instanceof ApiClientError
                ? categoryMutation.error.message
                : "No se pudo crear la categoría"}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCategoryModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={categoryMutation.isPending || !form.brandId}>
              {categoryMutation.isPending ? "Creando…" : "Crear categoría"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal movimiento */}
      <Modal
        open={Boolean(movementProduct) && canMoveStock}
        onClose={closeMovement}
        title={movementProduct ? `Movimiento · ${movementProduct.name}` : "Movimiento"}
        description={
          movementProduct
            ? `${movementProduct.brand.name}${
                movementProduct.dualMode
                  ? ` · Dual · 1 u = ${
                      movementProduct.unitWeight != null
                        ? formatQtyDisplay(movementProduct.unitWeight, true, 3)
                        : "?"
                    } kg`
                  : ` · ${movementProduct.baseUnit.symbol}`
              }`
            : undefined
        }
        size="3xl"
        bodyClassName="flex flex-col overflow-hidden p-0 sm:p-0"
        footer={
          movementProduct ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              {movementError ? (
                <p className="text-sm text-destructive">
                  {movementError instanceof ApiClientError
                    ? movementError.message
                    : "No se pudo registrar el movimiento"}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Revisá cantidad y motivo antes de confirmar.
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={closeMovement}>
                  Cerrar
                </Button>
                <Button
                  type="submit"
                  form="product-movement-form"
                  disabled={movementPending}
                >
                  {movementPending ? "Guardando…" : "Confirmar movimiento"}
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {movementProduct && (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
              {canViewInventory && (
                <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  <div className="rounded-xl border border-border/80 bg-gradient-to-br from-primary/[0.06] to-transparent px-3 py-2.5">
                    <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                      Stock actual
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-foreground">
                      {formatStockCell(
                        movementBalance,
                        movementProduct.dualMode ? "kg" : movementProduct.baseUnit.symbol,
                        movementProduct.dualMode
                          ? undefined
                          : movementProduct.baseUnitId,
                      )}
                    </p>
                  </div>
                  {movementProduct.dualMode && (
                    <div className="rounded-xl border border-border/80 bg-card px-3 py-2.5">
                      <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                        Peso por unidad
                      </p>
                      <p className="mt-0.5 text-sm font-semibold">
                        {movementProduct.unitWeight != null
                          ? `${formatQtyDisplay(movementProduct.unitWeight, true, 3)} kg`
                          : "—"}
                      </p>
                    </div>
                  )}
                  <div className="rounded-xl border border-border/80 bg-card px-3 py-2.5 sm:col-span-2 xl:col-span-1">
                    <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                      Tipo de operación
                    </p>
                    <p className="mt-0.5 text-sm font-semibold capitalize">
                      {movementMode === "entry"
                        ? "Entrada"
                        : movementMode === "adjustment"
                          ? "Ajuste"
                          : "Merma / vencimiento"}
                    </p>
                  </div>
                </div>
              )}

              <div
                className="mb-4 inline-flex flex-wrap rounded-full border border-border bg-muted/40 p-1"
                role="tablist"
                aria-label="Tipo de movimiento"
              >
                {canCreateInventory && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={movementMode === "entry"}
                    className={cn(
                      "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                      movementMode === "entry"
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    onClick={() => {
                      setMovementMode("entry");
                      setMovementForm((f) => ({
                        ...f,
                        asIntactUnits: Boolean(movementProduct.dualMode),
                        quantity: "",
                        quantityChange: "",
                      }));
                    }}
                  >
                    Entrada
                  </button>
                )}
                {canAuthorizeInventory && (
                  <>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={movementMode === "adjustment"}
                      className={cn(
                        "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                        movementMode === "adjustment"
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                      onClick={() => {
                        const asIntactUnits = Boolean(movementProduct.dualMode);
                        setMovementMode("adjustment");
                        setMovementForm((f) => ({
                          ...f,
                          asIntactUnits,
                          quantity: "",
                          quantityChange: adjustmentPrefill(
                            movementProduct,
                            balancesByProduct.get(movementProduct.id),
                            asIntactUnits,
                          ),
                        }));
                      }}
                    >
                      Ajuste
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={movementMode === "waste"}
                      className={cn(
                        "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                        movementMode === "waste"
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                      onClick={() => {
                        setMovementMode("waste");
                        setMovementForm((f) => ({
                          ...f,
                          asIntactUnits: false,
                          quantity: "",
                          quantityChange: "",
                        }));
                      }}
                    >
                      Merma / Vto.
                    </button>
                  </>
                )}
              </div>

              <form
                id="product-movement-form"
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={submitMovement}
              >
                {movementProduct.dualMode && (
                  <div className="space-y-2 sm:col-span-2">
                    <p className="text-sm font-medium text-foreground">¿En qué unidad cargás?</p>
                    <div className="inline-flex flex-wrap rounded-xl border border-border bg-muted/30 p-1">
                      <button
                        type="button"
                        className={cn(
                          "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                          movementAsUnits
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                        onClick={() =>
                          setMovementForm((f) => ({
                            ...f,
                            asIntactUnits: true,
                            quantity: "",
                            quantityChange:
                              movementMode === "adjustment"
                                ? adjustmentPrefill(
                                    movementProduct,
                                    balancesByProduct.get(movementProduct.id),
                                    true,
                                  )
                                : "",
                            expiresAt: "",
                          }))
                        }
                      >
                        Unidades (cuartas)
                      </button>
                      <button
                        type="button"
                        className={cn(
                          "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                          !movementAsUnits
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                        onClick={() =>
                          setMovementForm((f) => ({
                            ...f,
                            asIntactUnits: false,
                            quantity: "",
                            quantityChange:
                              movementMode === "adjustment"
                                ? adjustmentPrefill(
                                    movementProduct,
                                    balancesByProduct.get(movementProduct.id),
                                    false,
                                  )
                                : "",
                          }))
                        }
                      >
                        Kilos abiertos
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {movementMode === "adjustment"
                        ? movementAsUnits
                          ? "Indicá cuántas cuartas cerradas deberían quedar en stock."
                          : "Indicá cuántos kilos abiertos deberían quedar en stock."
                        : movementAsUnits
                          ? "Suma cuartas cerradas. Lo habitual al recibir mercadería."
                          : "Suma kilos ya abiertos (porción suelta). Poco frecuente."}
                    </p>
                  </div>
                )}

                {movementMode === "adjustment" ? (
                  <label className="block space-y-1.5 text-sm">
                    <span className="text-muted-foreground">
                      Stock real ({movementAsUnits ? "unidades" : movementQtySymbol}) *
                    </span>
                    <input
                      className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/15"
                      inputMode={movementQtyAllowsDecimal ? "decimal" : "numeric"}
                      required
                      value={movementForm.quantityChange}
                      onChange={(e) =>
                        setMovementForm((f) => ({
                          ...f,
                          quantityChange: formatQtyTyping(
                            e.target.value,
                            movementQtyAllowsDecimal,
                            movementQtyMaxDecimals,
                          ),
                        }))
                      }
                      placeholder={movementQtyPlaceholder}
                    />
                    <span className="text-xs text-muted-foreground">
                      Escribí la cantidad final que debería haber. El sistema calcula la
                      diferencia sola.
                    </span>
                  </label>
                ) : (
                  <label className="block space-y-1.5 text-sm">
                    <span className="text-muted-foreground">
                      {movementAsUnits
                        ? "Cantidad de unidades *"
                        : `Cantidad (${movementQtySymbol}) *`}
                    </span>
                    <input
                      className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/15"
                      inputMode={movementQtyAllowsDecimal ? "decimal" : "numeric"}
                      required
                      value={movementForm.quantity}
                      onChange={(e) =>
                        setMovementForm((f) => ({
                          ...f,
                          quantity: formatQtyTyping(
                            e.target.value,
                            movementQtyAllowsDecimal,
                            movementQtyMaxDecimals,
                          ),
                        }))
                      }
                      placeholder={movementQtyPlaceholder}
                    />
                  </label>
                )}

                {(movementMode === "entry" || movementMode === "adjustment") && (
                  <label className="block space-y-1.5 text-sm">
                    <span className="text-muted-foreground">
                      {movementProduct.dualMode ? "Costo por kg" : "Costo unitario"}
                    </span>
                    <input
                      className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/15"
                      inputMode="decimal"
                      value={movementForm.unitCost}
                      onChange={(e) =>
                        setMovementForm((f) => ({
                          ...f,
                          unitCost: formatMoneyTyping(e.target.value),
                        }))
                      }
                      placeholder="0,00"
                    />
                    {movementProduct.dualMode &&
                      movementAsUnits &&
                      movementUnitWeight > 0 && (
                        <span className="text-xs text-muted-foreground">
                          El costo se aplica por kg. 1 unidad ={" "}
                          {formatQtyDisplay(movementUnitWeight, true, 3)} kg.
                        </span>
                      )}
                  </label>
                )}

                {movementMode === "waste" && (
                  <label className="block space-y-1.5 text-sm">
                    <span className="text-muted-foreground">Tipo *</span>
                    <select
                      className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/15"
                      value={movementForm.type}
                      onChange={(e) =>
                        setMovementForm((f) => ({
                          ...f,
                          type: e.target.value as "WASTE" | "EXPIRY",
                        }))
                      }
                    >
                      <option value="WASTE">Merma</option>
                      <option value="EXPIRY">Vencimiento</option>
                    </select>
                  </label>
                )}

                {(movementMode === "entry" || movementMode === "adjustment") &&
                  !movementAsUnits && (
                    <label className="block space-y-1.5 text-sm">
                      <span className="text-muted-foreground">
                        Vencimiento del lote
                        {movementProduct.trackExpiry ? " *" : ""}
                      </span>
                      <input
                        className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/15"
                        type="date"
                        required={movementProduct.trackExpiry}
                        value={movementForm.expiresAt}
                        onChange={(e) =>
                          setMovementForm((f) => ({ ...f, expiresAt: e.target.value }))
                        }
                      />
                    </label>
                  )}

                <label className="block space-y-1.5 text-sm sm:col-span-2">
                  <span className="text-muted-foreground">Motivo *</span>
                  <input
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/15"
                    required
                    minLength={3}
                    value={movementForm.reason}
                    onChange={(e) =>
                      setMovementForm((f) => ({ ...f, reason: e.target.value }))
                    }
                    placeholder={
                      movementMode === "entry"
                        ? "Ej. Compra proveedor / reposición"
                        : movementMode === "adjustment"
                          ? "Ej. Conteo físico / corrección de inventario"
                          : "Ej. Producto dañado / vencido"
                    }
                  />
                </label>

                {movementMode === "adjustment" &&
                  movementForm.quantityChange.trim() !== "" &&
                  Number.isFinite(movementQtyParsed) && (
                    <div className="rounded-xl border border-accent/25 bg-accent/10 px-3 py-2.5 text-sm sm:col-span-2">
                      {movementAsUnits && movementPreviewKg != null ? (
                        <p>
                          {movementQtyParsed} unidad
                          {movementQtyParsed === 1 ? "" : "es"} intacta
                          {movementQtyParsed === 1 ? "" : "s"} ={" "}
                          <strong>
                            {formatQtyDisplay(movementPreviewKg, true, 3)} kg
                          </strong>
                        </p>
                      ) : null}
                      <p className={movementAsUnits && movementPreviewKg != null ? "mt-1" : undefined}>
                        Stock actual:{" "}
                        <strong>
                          {formatQtyDisplay(
                            movementCurrentStock,
                            !movementAsUnits && movementQtyAllowsDecimal,
                            movementQtyMaxDecimals,
                          )}{" "}
                          {movementAsUnits ? "u" : movementQtySymbol}
                        </strong>
                        {" → "}
                        quedará{" "}
                        <strong>
                          {formatQtyDisplay(
                            movementQtyParsed,
                            !movementAsUnits && movementQtyAllowsDecimal,
                            movementQtyMaxDecimals,
                          )}{" "}
                          {movementAsUnits ? "u" : movementQtySymbol}
                        </strong>
                        {movementAdjustmentDelta !== 0 ? (
                          <>
                            {" "}
                            (diferencia{" "}
                            {movementAdjustmentDelta > 0 ? "+" : ""}
                            {formatQtyDisplay(
                              movementAdjustmentDelta,
                              !movementAsUnits && movementQtyAllowsDecimal,
                              movementQtyMaxDecimals,
                            )}
                            )
                          </>
                        ) : (
                          <> (sin cambios)</>
                        )}
                      </p>
                    </div>
                  )}

                {movementMode === "entry" &&
                  movementProduct.dualMode &&
                  movementQtyParsed !== 0 &&
                  Number.isFinite(movementQtyParsed) && (
                    <div className="rounded-xl border border-accent/25 bg-accent/10 px-3 py-2.5 text-sm sm:col-span-2">
                      {movementAsUnits && movementPreviewKg != null ? (
                        <p>
                          {Math.abs(movementQtyParsed)} unidad
                          {Math.abs(movementQtyParsed) === 1 ? "" : "es"} ={" "}
                          <strong>
                            {formatQtyDisplay(movementPreviewKg, true, 3)} kg
                          </strong>
                        </p>
                      ) : (
                        <p>
                          Entrada en kilos abiertos:{" "}
                          <strong>
                            {formatQtyDisplay(Math.abs(movementQtyParsed), true, 3)} kg
                          </strong>
                        </p>
                      )}
                      {canViewInventory && movementBalance && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Stock actual: {movementBalance.intactUnits} u ·{" "}
                          {formatQtyDisplay(movementBalance.quantity, true, 3)} kg
                          {movementAsUnits
                            ? ` → quedaría ${
                                movementBalance.intactUnits + movementQtyParsed
                              } u`
                            : ` → abierto ${formatQtyDisplay(
                                movementBalance.quantity + movementQtyParsed,
                                true,
                                3,
                              )} kg`}
                        </p>
                      )}
                    </div>
                  )}

                {movementMode === "waste" && canAuthorizeInventory && (
                    <label className="flex items-center gap-2 text-sm sm:col-span-2">
                      <input
                        type="checkbox"
                        className="rounded border-input"
                        checked={movementForm.allowNegative}
                        onChange={(e) =>
                          setMovementForm((f) => ({
                            ...f,
                            allowNegative: e.target.checked,
                          }))
                        }
                      />
                      Permitir stock negativo
                    </label>
                  )}
              </form>
            </div>

            {canViewInventory && (
              <aside className="flex min-h-[280px] w-full shrink-0 flex-col border-t border-border bg-muted/20 lg:min-h-0 lg:w-[22rem] lg:border-t-0 lg:border-l xl:w-[26rem]">
                <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Historial</p>
                    <p className="text-xs text-muted-foreground">
                      {movementsTotal} movimiento{movementsTotal === 1 ? "" : "s"}
                    </p>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
                  {productMovementsQuery.isPending && !productMovementsQuery.data && (
                    <div className="px-1 py-2">
                      <SkeletonLines rows={5} />
                    </div>
                  )}
                  {!(productMovementsQuery.isPending && !productMovementsQuery.data) &&
                    (productMovementsQuery.data?.data.length ?? 0) === 0 && (
                      <p className="px-2 py-6 text-center text-sm text-muted-foreground">
                        Sin movimientos aún.
                      </p>
                    )}
                  <ul
                    className={cn(
                      "space-y-2",
                      productMovementsQuery.isFetching && productMovementsQuery.data
                        ? "opacity-70 transition-opacity"
                        : undefined,
                    )}
                  >
                    {(productMovementsQuery.data?.data ?? []).map((m) => {
                      const positive = m.quantityChange > 0;
                      return (
                        <li
                          key={m.id}
                          className="rounded-xl border border-border/70 bg-card px-3 py-2.5 shadow-sm"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-foreground">
                                {INVENTORY_MOVEMENT_LABELS[m.type as InventoryMovementType] ??
                                  m.type}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {new Date(m.createdAt).toLocaleString("es-AR")}
                              </p>
                            </div>
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                                positive
                                  ? "bg-emerald-500/10 text-emerald-700"
                                  : "bg-rose-500/10 text-rose-700",
                              )}
                            >
                              {positive ? "+" : ""}
                              {formatMovementQty(m.quantityChange, movementProduct)}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            Saldo → {formatMovementQty(m.balanceAfter, movementProduct)}
                          </p>
                          <p className="mt-1 line-clamp-2 text-xs text-foreground/80">
                            {m.reason}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/70 px-3 py-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={movementsSafePage <= 1 || productMovementsQuery.isFetching}
                    onClick={() => setMovementsPage((p) => Math.max(1, p - 1))}
                    aria-label="Página anterior"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Pág. {movementsSafePage}/{movementsTotalPages}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      movementsSafePage >= movementsTotalPages ||
                      productMovementsQuery.isFetching
                    }
                    onClick={() =>
                      setMovementsPage((p) => Math.min(movementsTotalPages, p + 1))
                    }
                    aria-label="Página siguiente"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </aside>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

export function ProductsPage() {
  return <ProductsSection />;
}
