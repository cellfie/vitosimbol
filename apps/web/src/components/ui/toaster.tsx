import { CheckCircle2, CircleAlert, Info, TriangleAlert, X } from "lucide-react";
import { useToastStore, type ToastVariant } from "@/stores/toast-store";
import { cn } from "@/lib/utils";

const variantStyles: Record<
  ToastVariant,
  { wrap: string; icon: string; Icon: typeof Info }
> = {
  success: {
    wrap: "border-accent/35 bg-card text-foreground",
    icon: "text-accent",
    Icon: CheckCircle2,
  },
  error: {
    wrap: "border-destructive/35 bg-card text-foreground",
    icon: "text-destructive",
    Icon: CircleAlert,
  },
  info: {
    wrap: "border-border bg-card text-foreground",
    icon: "text-primary",
    Icon: Info,
  },
  warning: {
    wrap: "border-amber-500/35 bg-card text-foreground",
    icon: "text-amber-700",
    Icon: TriangleAlert,
  },
};

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] flex flex-col items-center gap-2 p-3 sm:inset-x-auto sm:right-4 sm:top-4 sm:items-end sm:p-0"
      style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      aria-live="polite"
      aria-relevant="additions"
    >
      {toasts.map((item) => {
        const style = variantStyles[item.variant];
        const Icon = style.Icon;
        return (
          <div
            key={item.id}
            role="status"
            className={cn(
              "pointer-events-auto w-full max-w-[22rem] overflow-hidden rounded-xl border shadow-lg backdrop-blur-sm",
              style.wrap,
              item.exiting ? "animate-toast-out" : "animate-toast-in",
            )}
          >
            <div className="flex gap-2.5 px-3.5 py-3">
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", style.icon)} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-snug">{item.title}</p>
                {item.description && (
                  <p className="mt-0.5 text-xs text-muted-foreground">{item.description}</p>
                )}
                {item.actions && item.actions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {item.actions.map((action) => (
                      <button
                        key={action.label}
                        type="button"
                        className="rounded-md bg-primary/10 px-2 py-1 text-xs font-semibold text-primary transition hover:bg-primary/15"
                        onClick={() => {
                          action.onClick();
                          dismiss(item.id);
                        }}
                      >
                        {action.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label="Cerrar aviso"
                className="shrink-0 rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                onClick={() => dismiss(item.id)}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
