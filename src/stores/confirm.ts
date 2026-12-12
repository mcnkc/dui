import { create } from "zustand";

export interface ConfirmOptions {
  title: string;
  body?: string;
  confirmLabel?: string;
  danger?: boolean;
  /** require typing this text to enable the confirm button */
  typeToConfirm?: string;
}

interface ConfirmState {
  open: ConfirmOptions | null;
  resolve: ((ok: boolean) => void) | null;
  ask: (o: ConfirmOptions) => Promise<boolean>;
  close: (ok: boolean) => void;
}

export const useConfirm = create<ConfirmState>((set, get) => ({
  open: null,
  resolve: null,
  ask: (o) =>
    new Promise<boolean>((resolve) => {
      get().resolve?.(false);
      set({ open: o, resolve });
    }),
  close: (ok) => {
    get().resolve?.(ok);
    set({ open: null, resolve: null });
  },
}));

export const confirm = (o: ConfirmOptions) => useConfirm.getState().ask(o);
