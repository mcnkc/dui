import { create } from "zustand";

/**
 * Cross-feature hand-off of commands into the terminal. Works even when the terminal page has
 * not been mounted yet: the command waits here until the page consumes it.
 */
interface TermBus {
  pending: string | null;
  /** when set, the command may only go into a terminal of this server */
  pendingServer: string | null;
  setPending: (cmd: string | null, serverId?: string | null) => void;
}

export const useTermBus = create<TermBus>((set) => ({
  pending: null,
  pendingServer: null,
  setPending: (pending, serverId = null) => set({ pending, pendingServer: pending ? serverId : null }),
}));

/** Insert `cmd` (without Enter) into the active terminal; opens one if none exists. With
 * `serverId`, a terminal of that server is used (a new tab when the active one is another's). */
export function sendToTerminal(cmd: string, serverId?: string) {
  useTermBus.getState().setPending(cmd, serverId ?? null);
}
