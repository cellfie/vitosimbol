import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ListPaginationProps = {
  page: number;
  totalPages: number;
  total: number;
  label?: string;
  onPageChange: (page: number) => void;
  className?: string;
  compact?: boolean;
};

export function ListPagination({
  page,
  totalPages,
  total,
  label = "registros",
  onPageChange,
  className,
  compact = false,
}: ListPaginationProps) {
  if (total <= 0) return null;

  const safePage = Math.min(Math.max(1, page), Math.max(1, totalPages));

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card text-sm",
        compact ? "px-3 py-2.5" : "px-4 py-3",
        className,
      )}
    >
      <p className={cn("text-muted-foreground", compact && "text-xs")}>
        {total} {label}
        {" · "}
        {compact ? (
          <>
            Pág. {safePage}/{totalPages}
          </>
        ) : (
          <>
            Página {safePage} de {totalPages}
          </>
        )}
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
        >
          Anterior
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
        >
          Siguiente
        </Button>
      </div>
    </div>
  );
}
