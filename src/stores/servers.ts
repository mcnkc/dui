import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ConnStatus } from "@/types";

interface ServerState {
  activeId: string | null;
  statuses: Record<string, ConnStatus>;
  setActive: (id: string | null) => void;
  setStatus: (s: ConnStatus) => void;
  setStatuses: (list: ConnStatus[]) => void;
}

export const useServers = create<ServerState>()(
  persist(
    (set) => ({
      activeId: null,
      statuses: {},
      setActive: (activeId) => set({ activeId }),
      setStatus: (s) => set((st) => ({ statuses: { ...st.statuses, [s.serverId]: s } })),
      setStatuses: (list) => set({ statuses: Object.fromEntries(list.map((s) => [s.serverId, s])) }),
    }),
    { name: "dui-servers", partialize: (s) => ({ activeId: s.activeId }) },
  ),
);
