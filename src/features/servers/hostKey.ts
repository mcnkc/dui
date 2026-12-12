import { create } from "zustand";
import type { HostKeyInfo } from "@/types";

interface HostKeyState {
  info: HostKeyInfo | null;
  mismatch: boolean;
  resolve: ((trusted: boolean) => void) | null;
  ask: (info: HostKeyInfo, mismatch: boolean) => Promise<boolean>;
  close: (trusted: boolean) => void;
}

/** Host key verification prompt. Unknown keys are never accepted silently. */
export const useHostKey = create<HostKeyState>((set, get) => ({
  info: null,
  mismatch: false,
  resolve: null,
  ask: (info, mismatch) =>
    new Promise((resolve) => {
      get().resolve?.(false);
      set({ info, mismatch, resolve });
    }),
  close: (trusted) => {
    get().resolve?.(trusted);
    set({ info: null, resolve: null });
  },
}));
