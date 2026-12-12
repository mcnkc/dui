import { create } from "zustand";
import type { Metrics } from "@/types";

const MAX = 600; // ~30 min at 3 s

interface MetricsState {
  history: Record<string, Metrics[]>;
  push: (serverId: string, m: Metrics) => void;
  clear: (serverId: string) => void;
}

export const useMetrics = create<MetricsState>((set) => ({
  history: {},
  push: (serverId, m) =>
    set((s) => {
      const prev = s.history[serverId] ?? [];
      const next = prev.length >= MAX ? [...prev.slice(prev.length - MAX + 1), m] : [...prev, m];
      return { history: { ...s.history, [serverId]: next } };
    }),
  clear: (serverId) => set((s) => ({ history: { ...s.history, [serverId]: [] } })),
}));
