import { Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

export type SearchOption = {
  id: string;
  title: string;
  subtitle?: string;
  keywords?: string;
};

export function EntitySearchField({
  label,
  placeholder,
  options,
  valueId,
  onSelect,
  onClear,
  onCreateRequest,
  createLabel,
  disabled,
  emptyText = "Sin coincidencias.",
  className,
}: {
  label: string;
  placeholder: string;
  options: SearchOption[];
  valueId: string;
  onSelect: (id: string) => void;
  onClear: () => void;
  onCreateRequest?: (query: string) => void;
  createLabel?: (query: string) => string;
  disabled?: boolean;
  emptyText?: string;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selected = options.find((o) => o.id === valueId) ?? null;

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
    if (!q) return options.slice(0, 10);
    return options
      .filter((o) => {
        const hay = `${o.title} ${o.subtitle ?? ""} ${o.keywords ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 10);
  }, [options, query]);

  const exactMatch = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return false;
    return options.some((o) => o.title.toLowerCase() === q);
  }, [options, query]);

  if (selected) {
    return (
      <div className={cn("space-y-1.5", className)}>
        <span className="text-sm font-medium">{label}</span>
        <div className="flex items-center gap-2 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium leading-tight">{selected.title}</p>
            {selected.subtitle && (
              <p className="truncate text-[11px] text-muted-foreground">
                {selected.subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => {
              onClear();
              setQuery("");
            }}
            aria-label="Quitar selección"
            disabled={disabled}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className={cn("relative space-y-1.5", className)}>
      <span className="text-sm font-medium">{label}</span>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          className={cn(fieldClass, "pl-9")}
          placeholder={placeholder}
          value={query}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
        />
      </div>
      {open && (
        <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-border bg-card shadow-lg">
          {filtered.map((o) => (
            <button
              key={o.id}
              type="button"
              className="block w-full px-3 py-2.5 text-left hover:bg-muted"
              onClick={() => {
                onSelect(o.id);
                setQuery("");
                setOpen(false);
              }}
            >
              <p className="truncate text-sm font-medium">{o.title}</p>
              {o.subtitle && (
                <p className="truncate text-[11px] text-muted-foreground">{o.subtitle}</p>
              )}
            </button>
          ))}
          {filtered.length === 0 && (
            <p className="px-3 py-2.5 text-sm text-muted-foreground">{emptyText}</p>
          )}
          {onCreateRequest && query.trim() && !exactMatch && (
            <button
              type="button"
              className="flex w-full items-center gap-2 border-t border-border px-3 py-2.5 text-left text-sm font-medium text-primary hover:bg-muted"
              onClick={() => {
                onCreateRequest(query.trim());
                setOpen(false);
              }}
            >
              <Plus className="h-4 w-4" />
              {createLabel?.(query.trim()) ?? `Crear “${query.trim()}”`}
            </button>
          )}
          {onCreateRequest && !query.trim() && (
            <button
              type="button"
              className="flex w-full items-center gap-2 border-t border-border px-3 py-2.5 text-left text-sm font-medium text-primary hover:bg-muted"
              onClick={() => {
                onCreateRequest("");
                setOpen(false);
              }}
            >
              <Plus className="h-4 w-4" />
              Crear nuevo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
