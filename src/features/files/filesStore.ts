import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { FileEntry } from "@/types";

/** Dialogs opened from the toolbar / context menu. */
export type FileDialog =
  | { kind: "name"; mode: "mkdir" | "touch" | "rename" | "symlink"; entry?: FileEntry }
  | { kind: "moveCopy"; entries: FileEntry[]; copy: boolean }
  | { kind: "chmod"; entries: FileEntry[] }
  | { kind: "chown"; entries: FileEntry[] }
  | { kind: "compress"; entries: FileEntry[] }
  | { kind: "checksum"; entry: FileEntry };

interface FilesState {
  /** last remote directory per server */
  paths: Record<string, string>;
  showHidden: boolean;
  /** show DUI backup / partial-transfer files (hidden by default) */
  showBackups: boolean;
  localOpen: boolean;
  localPath: string | null;
  transfersOpen: boolean;
  searchOpen: boolean;
  dialog: FileDialog | null;
  /** paths selected in the remote pane (for DUI AI's view of the screen) */
  selection: string[];
  setSelection: (paths: string[]) => void;
  setPath: (serverId: string, path: string) => void;
  setShowHidden: (v: boolean) => void;
  setShowBackups: (v: boolean) => void;
  setLocalOpen: (v: boolean) => void;
  setLocalPath: (p: string) => void;
  setTransfersOpen: (v: boolean) => void;
  setSearchOpen: (v: boolean) => void;
  openDialog: (d: FileDialog | null) => void;
}

export const useFiles = create<FilesState>()(
  persist(
    (set) => ({
      paths: {},
      showHidden: false,
      showBackups: false,
      localOpen: false,
      localPath: null,
      transfersOpen: false,
      searchOpen: false,
      dialog: null,
      selection: [],
      setSelection: (selection) => set({ selection }),
      setPath: (serverId, path) => set((s) => ({ paths: { ...s.paths, [serverId]: path } })),
      setShowHidden: (showHidden) => set({ showHidden }),
      setShowBackups: (showBackups) => set({ showBackups }),
      setLocalOpen: (localOpen) => set({ localOpen }),
      setLocalPath: (localPath) => set({ localPath }),
      setTransfersOpen: (transfersOpen) => set({ transfersOpen }),
      setSearchOpen: (searchOpen) => set({ searchOpen }),
      openDialog: (dialog) => set({ dialog }),
    }),
    {
      name: "dui-files",
      partialize: (s) => ({
        paths: s.paths,
        showHidden: s.showHidden,
        showBackups: s.showBackups,
        localOpen: s.localOpen,
        localPath: s.localPath,
      }),
    },
  ),
);
