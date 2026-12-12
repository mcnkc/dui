import { create } from "zustand";

export type ToastKind = "info" | "ok" | "warn" | "err";

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
}

let seq = 1;

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  push: (t) => {
    const id = seq++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
    setTimeout(
      () => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
      t.kind === "err" ? 8000 : 4000,
    );
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}));

export const toast = {
  ok: (title: string, body?: string) => useToasts.getState().push({ kind: "ok", title, body }),
  info: (title: string, body?: string) => useToasts.getState().push({ kind: "info", title, body }),
  warn: (title: string, body?: string) => useToasts.getState().push({ kind: "warn", title, body }),
  err: (title: string, body?: string) => useToasts.getState().push({ kind: "err", title, body }),
};
