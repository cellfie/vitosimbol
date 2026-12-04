import { create } from "zustand";

export type InputDialogOptions = {
  title: string;
  description?: string;
  /** Etiqueta del campo (por defecto, el título). */
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  /** Si es true, el valor (sin espacios) debe tener al menos `minLength` caracteres. */
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  confirmLabel?: string;
};

type Request = {
  id: number;
  options: InputDialogOptions;
  resolve: (value: string | null) => void;
};

type InputDialogState = {
  request: Request | null;
  answer: (value: string) => void;
  cancel: () => void;
};

let seq = 0;

export const useInputDialogStore = create<InputDialogState>((set, get) => ({
  request: null,
  answer: (value) => {
    const current = get().request;
    if (!current) return;
    set({ request: null });
    current.resolve(value);
  },
  cancel: () => {
    const current = get().request;
    if (!current) return;
    set({ request: null });
    current.resolve(null);
  },
}));

/**
 * Reemplazo de `window.prompt` con el diseño del sistema.
 * Resuelve con el texto ingresado (puede ser "" si no es obligatorio) o `null` si se cancela.
 */
export function askText(options: InputDialogOptions): Promise<string | null> {
  const previous = useInputDialogStore.getState().request;
  previous?.resolve(null);
  return new Promise((resolve) => {
    useInputDialogStore.setState({
      request: { id: ++seq, options, resolve },
    });
  });
}
