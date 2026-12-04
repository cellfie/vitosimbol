import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ListPagination } from "@/components/ui/list-pagination";
import { Modal } from "@/components/ui/modal";
import { SkeletonTableRows } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ApiClientError } from "@/services/api";
import {
  createCategory,
  getBrands,
  getCategories,
  updateCategory,
  type CategoryDto,
} from "@/services/catalog";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/stores/toast-store";

const PAGE_SIZE = 12;

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

function mutationMessage(error: unknown, fallback: string) {
  return error instanceof ApiClientError || error instanceof Error
    ? error.message
    : fallback;
}

export function CategoriesSection() {
  const queryClient = useQueryClient();
  const canCreate = useAuthStore((s) => s.hasPermission("products:create"));
  const canEdit = useAuthStore((s) => s.hasPermission("products:edit"));

  const [brandFilter, setBrandFilter] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailCategory, setDetailCategory] = useState<CategoryDto | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  const [createForm, setCreateForm] = useState({ brandId: "", name: "" });
  const [editForm, setEditForm] = useState({ name: "", isActive: true });

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(query.trim().toLowerCase()), 200);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    setPage(1);
  }, [brandFilter, debouncedQ]);

  const brandsQuery = useQuery({ queryKey: ["brands"], queryFn: getBrands });
  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: () => getCategories(),
  });

  const brands = brandsQuery.data?.data ?? [];
  const filtered = useMemo(() => {
    const rows = categoriesQuery.data?.data ?? [];
    return rows.filter((c) => {
      if (brandFilter && c.brandId !== brandFilter) return false;
      if (!debouncedQ) return true;
      return (
        c.name.toLowerCase().includes(debouncedQ) ||
        c.brand.name.toLowerCase().includes(debouncedQ) ||
        c.slug.toLowerCase().includes(debouncedQ)
      );
    });
  }, [categoriesQuery.data?.data, brandFilter, debouncedQ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const createMutation = useMutation({
    mutationFn: createCategory,
    onSuccess: async () => {
      setCreateOpen(false);
      setCreateForm({ brandId: "", name: "" });
      toast.success("Categoría creada");
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (error) => {
      toast.error(mutationMessage(error, "No se pudo crear la categoría"));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: string;
      input: { name?: string; isActive?: boolean };
    }) => updateCategory(id, input),
    onSuccess: async (res) => {
      setEditOpen(false);
      setDetailCategory(res.data);
      toast.success("Categoría actualizada");
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (error) => {
      toast.error(mutationMessage(error, "No se pudo actualizar la categoría"));
    },
  });

  function openCreate() {
    createMutation.reset();
    setCreateForm({ brandId: brandFilter || "", name: "" });
    setCreateOpen(true);
  }

  function openDetail(category: CategoryDto) {
    setDetailCategory(category);
    updateMutation.reset();
  }

  function openEdit(category: CategoryDto) {
    setDetailCategory(category);
    setEditForm({ name: category.name, isActive: category.isActive });
    updateMutation.reset();
    setEditOpen(true);
  }

  const booting = categoriesQuery.isPending && !categoriesQuery.data;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Categorías del catálogo por marca, con productos asociados.
        </p>
        {canCreate && (
          <Button type="button" className="w-full sm:w-auto" onClick={openCreate}>
            Nueva categoría
          </Button>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className={cn(fieldClass, "pl-9")}
            placeholder="Buscar categoría, marca o slug…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          className={cn(fieldClass, "sm:w-48")}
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
      </div>

      {categoriesQuery.isError && (
        <div className="shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          {mutationMessage(categoriesQuery.error, "No se pudieron cargar las categorías.")}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-border bg-card">
        <div className="h-full overflow-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-muted/90 text-muted-foreground backdrop-blur">
              <tr>
                <th className="px-4 py-3 font-medium">Categoría</th>
                <th className="px-4 py-3 font-medium">Marca</th>
                <th className="px-4 py-3 font-medium">Productos</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody
              className={
                categoriesQuery.isFetching && !booting
                  ? "opacity-70 transition-opacity"
                  : undefined
              }
            >
              {booting && <SkeletonTableRows rows={6} cols={5} />}
              {!booting &&
                paged.map((category) => (
                  <tr
                    key={category.id}
                    className="border-t border-border transition-colors hover:bg-muted/40"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium">{category.name}</div>
                      <div className="text-xs text-muted-foreground">{category.slug}</div>
                    </td>
                    <td className="px-4 py-3">{category.brand.name}</td>
                    <td className="px-4 py-3 font-medium tabular-nums">
                      {category.productCount ?? 0}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-medium",
                          category.isActive
                            ? "bg-emerald-500/10 text-emerald-700"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {category.isActive ? "Activa" : "Inactiva"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openDetail(category)}
                        >
                          Detalle
                        </Button>
                        {canEdit && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openEdit(category)}
                          >
                            Editar
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!booting && filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-1 px-4 py-12 text-center">
              <p className="text-sm font-medium text-foreground">Sin categorías</p>
              <p className="text-xs text-muted-foreground">
                {debouncedQ || brandFilter
                  ? "No hay resultados con esos filtros."
                  : "Creá la primera categoría del catálogo."}
              </p>
            </div>
          )}
        </div>
      </div>

      {filtered.length > 0 && (
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          total={filtered.length}
          label="categorías"
          onPageChange={setPage}
          compact
        />
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nueva categoría"
        description="Solo necesitás la marca y el nombre."
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form="settings-create-category"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Creando…" : "Crear categoría"}
            </Button>
          </div>
        }
      >
        <form
          id="settings-create-category"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate({
              brandId: createForm.brandId,
              name: createForm.name.trim(),
            });
          }}
        >
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Marca *</span>
            <select
              className={fieldClass}
              required
              value={createForm.brandId}
              onChange={(e) => setCreateForm((f) => ({ ...f, brandId: e.target.value }))}
            >
              <option value="">Seleccionar</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Nombre *</span>
            <input
              className={fieldClass}
              required
              minLength={2}
              value={createForm.name}
              onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
            />
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailCategory) && !editOpen}
        onClose={() => setDetailCategory(null)}
        title={detailCategory?.name ?? "Categoría"}
        description="Detalle de la categoría y productos asociados."
        size="md"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {canEdit && detailCategory && (
              <Button type="button" variant="outline" onClick={() => openEdit(detailCategory)}>
                Editar
              </Button>
            )}
            <Button type="button" onClick={() => setDetailCategory(null)}>
              Cerrar
            </Button>
          </div>
        }
      >
        {detailCategory && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-muted/40 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">Marca</p>
              <p className="text-sm font-medium">{detailCategory.brand.name}</p>
            </div>
            <div className="rounded-lg bg-muted/40 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">Estado</p>
              <p className="text-sm font-medium">
                {detailCategory.isActive ? "Activa" : "Inactiva"}
              </p>
            </div>
            <div className="rounded-lg bg-muted/40 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">Slug</p>
              <p className="text-sm font-medium">{detailCategory.slug}</p>
            </div>
            <div className="rounded-lg bg-muted/40 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">Productos</p>
              <p className="text-sm font-medium">{detailCategory.productCount ?? 0}</p>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={editOpen && Boolean(detailCategory)}
        onClose={() => setEditOpen(false)}
        title="Editar categoría"
        description="Actualizá el nombre o el estado."
        size="md"
        nested
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form="settings-edit-category"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        }
      >
        <form
          id="settings-edit-category"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const id = detailCategory?.id;
            if (!id) return;
            updateMutation.mutate({
              id,
              input: {
                name: editForm.name.trim(),
                isActive: editForm.isActive,
              },
            });
          }}
        >
          <label className="block space-y-1.5 text-sm">
            <span className="text-muted-foreground">Nombre *</span>
            <input
              className={fieldClass}
              required
              minLength={2}
              value={editForm.name}
              onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input"
              checked={editForm.isActive}
              onChange={(e) => setEditForm((f) => ({ ...f, isActive: e.target.checked }))}
            />
            Categoría activa
          </label>
        </form>
      </Modal>
    </div>
  );
}
