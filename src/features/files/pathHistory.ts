import { create } from "zustand";
import { persist } from "zustand/middleware";

const MAX = 12;

interface PathHistoryState {
  /** most recent first, per bar (e.g. "remote:<serverId>", "local", "editor:<serverId>") */
  items: Record<string, string[]>;
  push: (key: string, path: string) => void;
}

/** Recently visited paths per path bar, shown as suggestions while typing (like Explorer). */
export const usePathHistory = create<PathHistoryState>()(
  persist(
    (set) => ({
      items: {},
      push: (key, path) =>
        set((s) => {
          const cur = s.items[key] ?? [];
          if (!path || cur[0] === path) return s;
          return { items: { ...s.items, [key]: [path, ...cur.filter((p) => p !== path)].slice(0, MAX) } };
        }),
    }),
    { name: "dui-path-history" },
  ),
);
