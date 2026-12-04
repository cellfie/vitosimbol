import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { useInputDialogStore } from "@/stores/input-dialog-store";

const fieldClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30";

/** Montado una sola vez en el shell: muestra los diálogos de `askText()`. */
export function InputDialogHost() {
  const request = useInputDialogStore((s) => s.request);
  const answer = useInputDialogStore((s) => s.answer);
  const cancel = useInputDialogStore((s) => s.cancel);

  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return;
    setValue(request.options.defaultValue ?? "");
    setError(null);
  }, [request]);

  if (!request) return null;

  const { options } = request;
  const minLength = options.required ? (options.minLength ?? 1) : 0;
  const trimmed = value.trim();

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (trimmed.length < minLength) {
      setError(`Ingresá al menos ${minLength} caracteres.`);
      return;
    }
    answer(trimmed);
  }

  return (
    <Modal
      open
      onClose={cancel}
      title={options.title}
      description={options.description}
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={cancel}>
            Cancelar
          </Button>
          <Button type="submit" form="input-dialog-form">
            {options.confirmLabel ?? "Aceptar"}
          </Button>
        </div>
      }
    >
      <form id="input-dialog-form" className="space-y-2" onSubmit={handleSubmit}>
        <label className="block space-y-1.5 text-sm">
          <span className="text-muted-foreground">
            {options.label ?? options.title}
            {options.required ? " *" : ""}
          </span>
          <input
            autoFocus
            className={cn(fieldClass)}
            value={value}
            placeholder={options.placeholder}
            maxLength={options.maxLength ?? 255}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
          />
        </label>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </form>
    </Modal>
  );
}
