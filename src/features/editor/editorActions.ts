import { AppError, errorMessage } from "@/lib/ipc";
import { filesApi } from "@/services/files";
import { useAi } from "@/stores/ai";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import type { FileContent } from "@/types";
import { useEditor, type EditorTab } from "./editorStore";

export type SaveResult = "saved" | "conflict" | "skipped" | "error";

const inFlight = new Set<string>();
const tab = (id: string): EditorTab | undefined => useEditor.getState().tabs.find((t) => t.id === id);

/**
 * Save a tab to its own server (never the active one). Uses the loaded hash for
 * conflict detection unless `force`. Autosave backs up at most once per session.
 */
export async function saveTab(
  id: string,
  opts: { force?: boolean; auto?: boolean } = {},
): Promise<SaveResult> {
  const t = tab(id);
  if (!t || t.binary || inFlight.has(id)) return "skipped";
  inFlight.add(id);
  const content = t.content;
  const wantBackup = useEditor.getState().backup && (!opts.auto || !t.backedUp);
  try {
    const r = await filesApi.write(t.serverId, {
      path: t.path,
      content,
      expectedSha256: t.sha256,
      force: opts.force ?? false,
      backup: wantBackup,
    });
    useEditor.getState().patch(id, {
      original: content,
      sha256: r.sha256,
      mtime: r.mtime,
      size: r.size,
      conflict: false,
      remoteChanged: false,
      backedUp: t.backedUp || !!r.backupPath,
    });
    if (!opts.auto) toast.ok("Kaydedildi", r.backupPath ? `Yedek: ${r.backupPath}` : t.path);
    return "saved";
  } catch (e) {
    if (e instanceof AppError && e.kind === "conflict") {
      useEditor.getState().patch(id, { conflict: true });
      return "conflict";
    }
    toast.err("Kaydedilemedi", `${t.path}\n${errorMessage(e)}`);
    return "error";
  } finally {
    inFlight.delete(id);
  }
}

/** Read the current server copy of a tab's file. */
export function fetchRemote(t: EditorTab): Promise<FileContent> {
  return filesApi.read(t.serverId, t.path);
}

/** Replace the buffer with the server copy. */
export async function reloadTab(id: string): Promise<void> {
  const t = tab(id);
  if (!t) return;
  try {
    useEditor.getState().loadRemote(id, await fetchRemote(t));
    toast.info("Sunucudaki sürüm yüklendi", t.path);
  } catch (e) {
    toast.err("Yeniden yüklenemedi", errorMessage(e));
  }
}

/** Dismiss the "changed on server" banner; the next save still detects the conflict by hash. */
export async function acknowledgeRemote(id: string): Promise<void> {
  const t = tab(id);
  if (!t) return;
  try {
    const st = await filesApi.stat(t.serverId, t.path);
    useEditor.getState().patch(id, { remoteChanged: false, mtime: st.mtime });
  } catch (e) {
    toast.err("Dosya durumu okunamadı", errorMessage(e));
  }
}

/** Attach the file (first 30k chars) to the AI panel. */
export function askAiAboutTab(t: EditorTab) {
  const max = 30_000;
  const body = t.content.length > max ? `${t.content.slice(0, max)}\n… (kısaltıldı)` : t.content;
  useAi.getState().setAttachment({
    label: t.path,
    content: body,
    source: { kind: "file", serverId: t.serverId, path: t.path },
  });
  useUi.getState().setAiOpen(true);
}

/** Pretty-print JSON; returns null when the text is not valid JSON. */
export function formatJson(text: string): string | null {
  try {
    return `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
  } catch {
    return null;
  }
}
