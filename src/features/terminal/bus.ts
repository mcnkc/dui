import { create } from "zustand";

/**
 * Cross-feature hand-off of commands into the terminal. Works even when the terminal page has
 * not been mounted yet: the command waits here until the page consumes it.
 */
interface TermBus {
  pending: string | null;
  setPending: (cmd: string | null) => void;
}

export const useTermBus = create<TermBus>((set) => ({
  pending: null,
  setPending: (pending) => set({ pending }),
}));

/** Insert `cmd` (without Enter) into the active terminal; opens one if none exists. */
export function sendToTerminal(cmd: string) {
  useTermBus.getState().setPending(cmd);
}
