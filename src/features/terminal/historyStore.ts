import { create } from "zustand";
import { persist } from "zustand/middleware";

const MAX = 300;

interface HistoryState {
  byServer: Record<string, string[]>;
  add: (serverId: string, line: string) => void;
  remove: (serverId: string, line: string) => void;
  clear: (serverId: string) => void;
}

/** Per-server list of command lines submitted in the terminal (newest first). */
export const useTermHistory = create<HistoryState>()(
  persist(
    (set) => ({
      byServer: {},
      add: (serverId, line) =>
        set((s) => {
          const prev = (s.byServer[serverId] ?? []).filter((l) => l !== line);
          return { byServer: { ...s.byServer, [serverId]: [line, ...prev].slice(0, MAX) } };
        }),
      remove: (serverId, line) =>
        set((s) => ({
          byServer: { ...s.byServer, [serverId]: (s.byServer[serverId] ?? []).filter((l) => l !== line) },
        })),
      clear: (serverId) => set((s) => ({ byServer: { ...s.byServer, [serverId]: [] } })),
    }),
    { name: "dui-terminal-history" },
  ),
);
