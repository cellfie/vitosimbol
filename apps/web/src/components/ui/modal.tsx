import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Modal({
  open,
  onClose,
  title,
  description,
  headerExtra,
  children,
  footer,
  size = "lg",
  nested = false,
  bodyClassName,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** Contenido debajo del título (misma columna), antes del botón cerrar. */
  headerExtra?: ReactNode;
  children: ReactNode;
  /** Acciones fijas al pie del modal (fuera del scroll). */
  footer?: ReactNode;
  size?: "md" | "lg" | "xl" | "2xl" | "3xl";
  nested?: boolean;
  /** Clases extra del cuerpo (p. ej. overflow-hidden para layouts internos). */
  bodyClassName?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    if (!nested) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        window.removeEventListener("keydown", onKey);
        document.body.style.overflow = prev;
      };
    }
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, nested]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 flex items-end justify-center p-3 sm:items-center sm:p-6",
        nested ? "z-[60]" : "z-50",
      )}
      role="presentation"
    >
      <button
        type="button"
        className="absolute inset-0 bg-foreground/45"
        tabIndex={-1}
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={cn(
          "relative z-10 flex max-h-[min(92svh,920px)] w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl",
          size === "md" && "sm:max-w-md",
          size === "lg" && "sm:max-w-2xl",
          size === "xl" && "sm:max-w-4xl",
          size === "2xl" && "sm:max-w-5xl",
          size === "3xl" && "sm:max-w-6xl",
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1 space-y-2">
            <h2 id="modal-title" className="font-display text-lg font-semibold leading-tight sm:text-xl">
              {title}
            </h2>
            {headerExtra}
            {!headerExtra && description && (
              <p className="text-sm text-muted-foreground">{description}</p>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Cerrar ventana"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div
          className={cn(
            "min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5",
            bodyClassName,
          )}
        >
          {children}
        </div>
        {footer ? (
          <div className="shrink-0 border-t border-border bg-card px-4 py-3 sm:px-5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
