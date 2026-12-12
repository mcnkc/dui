import { create } from "zustand";
import type { ServerProfile } from "@/types";

interface ServerDialogState {
  open: boolean;
  editing: ServerProfile | null;
  openNew: () => void;
  openEdit: (s: ServerProfile) => void;
  close: () => void;
}

export const useServerDialog = create<ServerDialogState>((set) => ({
  open: false,
  editing: null,
  openNew: () => set({ open: true, editing: null }),
  openEdit: (editing) => set({ open: true, editing }),
  close: () => set({ open: false, editing: null }),
}));
