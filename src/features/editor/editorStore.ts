import { create } from "zustand";
import { persist } from "zustand/middleware";
import { errorMessage } from "@/lib/ipc";
import { filesApi } from "@/services/files";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import type { FileContent } from "@/types";
import { detectLanguage } from "./language";

export interface EditorTab {
  /** `${serverId}::${path}` */
  id: string;
  serverId: string;
  path: string;
  content: string;
  /** content as last loaded from / saved to the server */
  original: string;
  /** sha256 of `original` — sent as expectedSha256 on save */
  sha256: string;
  mtime: number | null;
  size: number;
  language: string;
  binary: boolean;
  /** server copy changed since load (detected by stat polling) */
  remoteChanged: boolean;
  /** last save was rejected because the server copy changed */
  conflict: boolean;
  /** a `.dui-bak-*` backup was written this session (autosave backs up once) */
  backedUp: boolean;
}

export const tabId = (serverId: string, path: string) => `${serverId}::${path}`;
export const isDirty = (t: EditorTab) => !t.binary && t.content !== t.original;

interface EditorState {
  tabs: EditorTab[];
  activeId: string | null;
  backup: boolean;
  autosave: boolean;
  setActive: (id: string) => void;
  add: (serverId: string, file: FileContent) => void;
  close: (id: string) => void;
  setContent: (id: string, content: string) => void;
  patch: (id: string, p: Partial<EditorTab>) => void;
  /** replace buffer + baseline with the server copy */
  loadRemote: (id: string, file: FileContent) => void;
  setBackup: (v: boolean) => void;
  setAutosave: (v: boolean) => void;
}

function fromContent(serverId: string, f: FileContent): EditorTab {
  return {
    id: tabId(serverId, f.path),
    serverId,
    path: f.path,
    content: f.content,
    original: f.content,
    sha256: f.sha256,
    mtime: f.mtime,
    size: f.size,
    language: detectLanguage(f.path),
    binary: f.binary,
    remoteChanged: false,
    conflict: false,
    backedUp: false,
  };
}

export const useEditor = create<EditorState>()(
  persist(
    (set) => ({
      tabs: [],
      activeId: null,
      backup: true,
      autosave: false,
      setActive: (activeId) => set({ activeId }),
      add: (serverId, file) =>
        set((s) => {
          const tab = fromContent(serverId, file);
          const exists = s.tabs.some((t) => t.id === tab.id);
          return {
            tabs: exists ? s.tabs.map((t) => (t.id === tab.id ? tab : t)) : [...s.tabs, tab],
            activeId: tab.id,
          };
        }),
      close: (id) =>
        set((s) => {
          const i = s.tabs.findIndex((t) => t.id === id);
          const tabs = s.tabs.filter((t) => t.id !== id);
          const activeId = s.activeId === id ? (tabs[Math.min(i, tabs.length - 1)]?.id ?? null) : s.activeId;
          return { tabs, activeId };
        }),
      setContent: (id, content) =>
        set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, content } : t)) })),
      patch: (id, p) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...p } : t)) })),
      loadRemote: (id, f) =>
        set((s) => ({
          tabs: s.tabs.map((t) =>
            t.id === id
              ? {
                  ...t,
                  content: f.content,
                  original: f.content,
                  sha256: f.sha256,
                  mtime: f.mtime,
                  size: f.size,
                  binary: f.binary,
                  remoteChanged: false,
                  conflict: false,
                }
              : t,
          ),
        })),
      setBackup: (backup) => set({ backup }),
      setAutosave: (autosave) => set({ autosave }),
    }),
    { name: "dui-editor", partialize: (s) => ({ backup: s.backup, autosave: s.autosave }) },
  ),
);

/** Open (or focus) a remote file in the editor and navigate there. */
export async function openInEditor(serverId: string, path: string): Promise<void> {
  const st = useEditor.getState();
  const id = tabId(serverId, path);
  if (st.tabs.some((t) => t.id === id)) {
    st.setActive(id);
    useUi.getState().go("editor");
    return;
  }
  try {
    const file = await filesApi.read(serverId, path);
    useEditor.getState().add(serverId, file);
    useUi.getState().go("editor");
  } catch (e) {
    toast.err("Dosya açılamadı", `${path}\n${errorMessage(e)}`);
  }
}
