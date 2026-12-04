import { create } from "zustand";

export type ToastVariant = "success" | "error" | "info" | "warning";

export type ToastAction = {
  label: string;
  onClick: () => void;
};

export type ToastItem = {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
  duration: number;
  actions?: ToastAction[];
  exiting?: boolean;
};

type ToastInput = {
  title: string;
  description?: string;
  variant?: ToastVariant;
  duration?: number;
  actions?: ToastAction[];
};

type ToastState = {
  toasts: ToastItem[];
  push: (input: ToastInput) => string;
  dismiss: (id: string) => void;
  clear: () => void;
};

let seq = 0;
const timers = new Map<string, number>();

function defaultDuration(input: ToastInput) {
  if (input.duration != null) return input.duration;
  if (input.actions?.length) return 8_000;
  if (input.variant === "error") return 5_000;
  return 3_500;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (input) => {
    const id = `toast-${Date.now()}-${++seq}`;
    const variant = input.variant ?? "info";
    const duration = defaultDuration({ ...input, variant });
    const item: ToastItem = {
      id,
      title: input.title,
      description: input.description,
      variant,
      duration,
      actions: input.actions,
    };
    set((s) => ({
      toasts: [...s.toasts.slice(-4), item],
    }));
    if (duration > 0) {
      const timer = window.setTimeout(() => get().dismiss(id), duration);
      timers.set(id, timer);
    }
    return id;
  },
  dismiss: (id) => {
    const timer = timers.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timers.delete(id);
    }
    set((s) => ({
      toasts: s.toasts.map((t) => (t.id === id ? { ...t, exiting: true } : t)),
    }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 220);
  },
  clear: () => {
    for (const timer of timers.values()) window.clearTimeout(timer);
    timers.clear();
    set({ toasts: [] });
  },
}));

export const toast = {
  show: (input: ToastInput) => useToastStore.getState().push(input),
  success: (title: string, opts?: Omit<ToastInput, "title" | "variant">) =>
    useToastStore.getState().push({ ...opts, title, variant: "success" }),
  error: (title: string, opts?: Omit<ToastInput, "title" | "variant">) =>
    useToastStore.getState().push({ ...opts, title, variant: "error" }),
  info: (title: string, opts?: Omit<ToastInput, "title" | "variant">) =>
    useToastStore.getState().push({ ...opts, title, variant: "info" }),
  warning: (title: string, opts?: Omit<ToastInput, "title" | "variant">) =>
    useToastStore.getState().push({ ...opts, title, variant: "warning" }),
  dismiss: (id: string) => useToastStore.getState().dismiss(id),
};
