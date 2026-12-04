import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, UserRound, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiClientError } from "@/services/api";
import {
  createCustomer,
  type CustomerDto,
} from "@/services/customers";
import { cn } from "@/lib/utils";

function money(n: number) {
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS" });
}

export function CustomerSearchField({
  customers,
  customerId,
  customerName,
  onSelect,
  onNameChange,
  compact = false,
  className,
}: {
  customers: CustomerDto[];
  customerId: string;
  customerName: string;
  onSelect: (customer: CustomerDto | null) => void;
  onNameChange: (name: string) => void;
  compact?: boolean;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [createPhone, setCreatePhone] = useState("");
  const [createCredit, setCreateCredit] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = customers.find((c) => c.id === customerId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = customers.filter((c) => c.isActive);
    if (!q) return list.slice(0, 8);
    return list
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.phone ?? "").toLowerCase().includes(q) ||
          (c.document ?? "").toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [customers, query]);

  const exactName = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return false;
    return customers.some((c) => c.isActive && c.name.toLowerCase() === q);
  }, [customers, query]);

  const createMutation = useMutation({
    mutationFn: createCustomer,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["customers-pos"] });
      onSelect(res.data);
      setQuery("");
      setCreating(false);
      setCreatePhone("");
      setCreateCredit(true);
      setError(null);
      setOpen(false);
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : "No se pudo crear el cliente");
    },
  });

  function clearSelection() {
    onSelect(null);
    onNameChange("");
    setQuery("");
    setOpen(false);
  }

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
        Cliente
      </label>
      {selected ? (
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-2.5",
            compact ? "h-9" : "h-10",
          )}
        >
          <UserRound className="h-3.5 w-3.5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium leading-tight">{selected.name}</p>
            <p className="truncate text-[10px] text-muted-foreground">
              {selected.creditEnabled
                ? `CC · saldo ${money(selected.currentBalance)}`
                : "Sin cuenta corriente"}
            </p>
          </div>
          <button
            type="button"
            className="rounded-md p-1 text-muted-foreground hover:bg-background/80 hover:text-foreground"
            aria-label="Quitar cliente"
            onClick={clearSelection}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            className={cn(
              "w-full rounded-lg border border-input bg-background pl-8 pr-2.5 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/25",
              compact ? "h-9" : "h-10",
            )}
            value={query || customerName}
            placeholder="Buscar o crear cliente…"
            onFocus={() => {
              setOpen(true);
              if (customerName && !query) setQuery(customerName);
            }}
            onChange={(e) => {
              const v = e.target.value;
              setQuery(v);
              onNameChange(v);
              setOpen(true);
              setCreating(false);
              setError(null);
            }}
          />
        </div>
      )}

      {open && !selected && (
        <div className="absolute left-0 right-0 z-40 mt-1 overflow-hidden rounded-xl border border-border bg-card shadow-xl">
          <ul className="max-h-44 overflow-y-auto overscroll-contain py-1">
            {filtered.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition hover:bg-muted/70"
                  onClick={() => {
                    onSelect(c);
                    setQuery("");
                    setOpen(false);
                    setCreating(false);
                  }}
                >
                  <span className="min-w-0 truncate font-medium">{c.name}</span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">
                    {c.creditEnabled ? money(c.currentBalance) : "—"}
                  </span>
                </button>
              </li>
            ))}
            {filtered.length === 0 && query.trim().length > 0 && (
              <li className="px-3 py-2 text-xs text-muted-foreground">Sin coincidencias</li>
            )}
          </ul>

          {query.trim().length >= 2 && !exactName && (
            <div className="border-t border-border bg-muted/20 p-2">
              {!creating ? (
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-medium text-primary transition hover:bg-accent/15"
                  onClick={() => setCreating(true)}
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  Crear “{query.trim()}”
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="px-1 text-xs text-muted-foreground">
                    Nuevo cliente: <strong className="text-foreground">{query.trim()}</strong>
                  </p>
                  <input
                    className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
                    placeholder="Teléfono (opcional)"
                    inputMode="tel"
                    value={createPhone}
                    onChange={(e) => setCreatePhone(e.target.value)}
                  />
                  <label className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={createCredit}
                      onChange={(e) => setCreateCredit(e.target.checked)}
                    />
                    Habilitar cuenta corriente
                  </label>
                  {error && <p className="px-1 text-xs text-destructive">{error}</p>}
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => {
                        setCreating(false);
                        setError(null);
                      }}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-8"
                      disabled={createMutation.isPending}
                      onClick={() =>
                        createMutation.mutate({
                          name: query.trim(),
                          phone: createPhone.trim() || null,
                          creditEnabled: createCredit,
                          isActive: true,
                        })
                      }
                    >
                      {createMutation.isPending ? "Creando…" : "Crear"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
