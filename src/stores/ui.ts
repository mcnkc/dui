import { create } from "zustand";
import { persist } from "zustand/middleware";

export type PageId =
  | "overview"
  | "files"
  | "terminal"
  | "editor"
  | "monitoring"
  | "processes"
  | "network"
  | "system"
  | "deployments"
  | "activity"
  | "settings";

interface UiState {
  sidebarOpen: boolean;
  aiOpen: boolean;
  page: PageId;
  paletteOpen: boolean;
  /** pages visited at least once — kept mounted (terminal/editor sessions survive navigation) */
  visited: PageId[];
  toggleSidebar: () => void;
  setAiOpen: (open: boolean) => void;
  toggleAi: () => void;
  go: (page: PageId) => void;
  setPalette: (open: boolean) => void;
}

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      aiOpen: false,
      page: "overview",
      paletteOpen: false,
      visited: ["overview"],
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setAiOpen: (aiOpen) => set({ aiOpen }),
      toggleAi: () => set((s) => ({ aiOpen: !s.aiOpen })),
      go: (page) =>
        set((s) => ({ page, visited: s.visited.includes(page) ? s.visited : [...s.visited, page] })),
      setPalette: (paletteOpen) => set({ paletteOpen }),
    }),
    {
      name: "dui-ui",
      partialize: (s) => ({ sidebarOpen: s.sidebarOpen, aiOpen: s.aiOpen, page: s.page }),
      merge: (persisted, current) => {
        const p = persisted as Partial<UiState>;
        return { ...current, ...p, visited: [p.page ?? current.page] };
      },
    },
  ),
);

export const PAGE_TITLES: Record<PageId, string> = {
  overview: "Genel Bakış",
  files: "Dosya Yöneticisi",
  terminal: "Terminal",
  editor: "Kod Editörü",
  monitoring: "İzleme",
  processes: "Süreçler",
  network: "Ağ",
  system: "Sistem",
  deployments: "Dağıtımlar",
  activity: "Etkinlik Geçmişi",
  settings: "Ayarlar",
};
