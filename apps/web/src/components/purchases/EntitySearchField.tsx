import { Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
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
  /** `select` = chip al elegir. `picker` = siempre buscador (agregar al vuelo). */
  variant = "select",
  autoFocus = false,
  inputRef,
}: {
  label?: string;
  placeholder: string;
  options: SearchOption[];
  valueId?: string;
  onSelect: (id: string) => void;
  onClear?: () => void;
  onCreateRequest?: (query: string) => void;
  createLabel?: (query: string) => string;
  disabled?: boolean;
  emptyText?: string;
  className?: string;
  variant?: "select" | "picker";
  autoFocus?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const localInputRef = useRef<HTMLInputElement>(null);
  const resolvedInputRef = inputRef ?? localInputRef;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);

  const selected =
    variant === "select" && valueId
      ? (options.find((o) => o.id === valueId) ?? null)
      : null;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  useEffect(() => {
    setHighlight(0);
  }, [query, open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 12);
    return options
      .filter((o) => {
        const hay = `${o.title} ${o.subtitle ?? ""} ${o.keywords ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [options, query]);

  const exactMatch = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return false;
    return options.some((o) => o.title.toLowerCase() === q);
  }, [options, query]);

  function pick(id: string) {
    onSelect(id);
    setQuery("");
    setOpen(false);
    if (variant === "picker") {
      window.setTimeout(() => resolvedInputRef.current?.focus(), 0);
    }
  }

  if (selected) {
    return (
      <div className={cn("space-y-1.5", className)}>
        {label ? <span className="text-sm font-medium">{label}</span> : null}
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
              onClear?.();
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
      {label ? <span className="text-sm font-medium">{label}</span> : null}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={resolvedInputRef}
          className={cn(fieldClass, "pl-9")}
          placeholder={placeholder}
          value={query}
          disabled={disabled}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
              setOpen(true);
              return;
            }
            if (e.key === "Escape") {
              setOpen(false);
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHighlight((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlight((h) => Math.max(h - 1, 0));
              return;
            }
            if (e.key === "Enter" && filtered[highlight]) {
              e.preventDefault();
              pick(filtered[highlight].id);
            }
          }}
        />
      </div>
      {open && (
        <div className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-border bg-card shadow-lg">
          {filtered.map((o, index) => (
            <button
              key={o.id}
              type="button"
              className={cn(
                "block w-full px-3 py-2.5 text-left hover:bg-muted",
                index === highlight && "bg-muted",
              )}
              onMouseEnter={() => setHighlight(index)}
              onClick={() => pick(o.id)}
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
                setQuery("");
                setOpen(false);
              }}
            >
              <Plus className="h-4 w-4" />
              {createLabel?.(query.trim()) ?? `Crear “${query.trim()}”`}
            </button>
          )}
          {onCreateRequest && !query.trim() && variant === "select" && (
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
