import { useEffect } from "react";
import { filesApi } from "@/services/files";
import { isDirty, useEditor, type EditorTab } from "./editorStore";
import { saveTab } from "./editorActions";

const findTab = (id: string) => useEditor.getState().tabs.find((t) => t.id === id);

/** Poll the active tab's remote mtime (on window focus and every 30 s). */
export function useRemoteWatch(tabId: string | null, enabled: boolean) {
  useEffect(() => {
    if (!enabled || !tabId) return;
    let alive = true;
    const check = async () => {
      const t = findTab(tabId);
      if (!t || t.remoteChanged || t.conflict) return;
      try {
        const st = await filesApi.stat(t.serverId, t.path);
        const now = findTab(tabId);
        // ignore if our own save changed the baseline while the stat was in flight
        if (alive && now && now.mtime === t.mtime && st.mtime !== t.mtime) {
          useEditor.getState().patch(tabId, { remoteChanged: true });
        }
      } catch {
        /* offline / deleted — the save path reports real errors */
      }
    };
    void check();
    window.addEventListener("focus", check);
    const iv = window.setInterval(check, 30_000);
    return () => {
      alive = false;
      window.removeEventListener("focus", check);
      window.clearInterval(iv);
    };
  }, [tabId, enabled]);
}

/** Debounced (1.5 s) autosave of the active tab; never while a conflict is pending. */
export function useAutosave(tab: EditorTab | undefined, enabled: boolean, onConflict: (id: string) => void) {
  const id = tab?.id;
  const content = tab?.content;
  const blocked = !tab || tab.binary || tab.conflict || tab.remoteChanged || !isDirty(tab);
  useEffect(() => {
    if (!enabled || blocked || !id) return;
    const h = window.setTimeout(async () => {
      if ((await saveTab(id, { auto: true })) === "conflict") onConflict(id);
    }, 1500);
    return () => window.clearTimeout(h);
  }, [enabled, blocked, id, content, onConflict]);
}
