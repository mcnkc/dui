import { create } from "zustand";

export type PaneStatus = "idle" | "opening" | "open" | "closed";

export interface TermTab {
  id: string;
  serverId: string;
  /** pane keys; a split tab has two */
  panes: string[];
}

interface TermState {
  tabs: TermTab[];
  activeTab: string | null;
  activePane: string | null;
  status: Record<string, PaneStatus>;
  searchOpen: boolean;
  addTab: (tab: TermTab) => void;
  removeTab: (id: string) => void;
  addPane: (tabId: string, key: string) => void;
  removePane: (tabId: string, key: string) => void;
  focus: (tabId: string, pane?: string) => void;
  setStatus: (key: string, s: PaneStatus) => void;
  setSearchOpen: (o: boolean) => void;
}

/** Terminal tab layout. xterm instances themselves live in the session registry (sessions.ts). */
export const useTerm = create<TermState>((set) => ({
  tabs: [],
  activeTab: null,
  activePane: null,
  status: {},
  searchOpen: false,
  addTab: (tab) => set((s) => ({ tabs: [...s.tabs, tab], activeTab: tab.id, activePane: tab.panes[0] })),
  removeTab: (id) =>
    set((s) => {
      const i = s.tabs.findIndex((t) => t.id === id);
      const tabs = s.tabs.filter((t) => t.id !== id);
      if (s.activeTab !== id) return { tabs };
      const next = tabs[Math.min(i, tabs.length - 1)];
      return { tabs, activeTab: next?.id ?? null, activePane: next?.panes[0] ?? null };
    }),
  addPane: (tabId, key) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, panes: [...t.panes, key] } : t)),
      activePane: key,
    })),
  removePane: (tabId, key) =>
    set((s) => {
      const tabs = s.tabs.map((t) =>
        t.id === tabId ? { ...t, panes: t.panes.filter((p) => p !== key) } : t,
      );
      const tab = tabs.find((t) => t.id === tabId);
      return { tabs, activePane: s.activePane === key ? (tab?.panes[0] ?? null) : s.activePane };
    }),
  focus: (tabId, pane) =>
    set((s) => ({
      activeTab: tabId,
      activePane: pane ?? s.tabs.find((t) => t.id === tabId)?.panes[0] ?? null,
    })),
  setStatus: (key, st) => set((s) => ({ status: { ...s.status, [key]: st } })),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
}));
