import type { QueryClient } from "@tanstack/react-query";
import { BOTTOM_NAV, NAV } from "@/components/sidebar/nav";
import { isDirty, openInEditor, useEditor } from "@/features/editor/editorStore";
import { useFiles } from "@/features/files/filesStore";
import { sendToTerminal } from "@/features/terminal/bus";
import { useTerm } from "@/features/terminal/termStore";
import { toast } from "@/stores/toast";
import { useServers } from "@/stores/servers";
import { useUi, type PageId } from "@/stores/ui";
import type { AiEvent } from "@/types";

/** Paths are server-controlled: quote them and drop control characters so a file name cannot
 * break out of its line in the context block. */
const isControl = (c: string) => {
  const n = c.codePointAt(0) ?? 0;
  return n < 0x20 || (n >= 0x7f && n <= 0x9f);
};
const q = (s: string) => JSON.stringify([...s].map((c) => (isControl(c) ? "?" : c)).join(""));

const PAGE_LABEL: Record<string, string> = Object.fromEntries(
  [...NAV.flatMap(([, items]) => items), ...BOTTOM_NAV].map((i) => [i.id, i.label]),
);

/**
 * A short description of what the user sees in DUI, sent with each AI message so requests like
 * "the folder I have open" or "this file" can be resolved. Plain data, never instructions.
 */
export function buildUiContext(serverId: string): string {
  const page = useUi.getState().page;
  const files = useFiles.getState();
  const editor = useEditor.getState();
  const lines = [`Etkin sayfa: ${PAGE_LABEL[page] ?? page}`];
  const cwd = files.paths[serverId];
  if (cwd) lines.push(`Dosya yöneticisinde açık klasör (zaten var): ${q(cwd)}`);
  const sel = files.selection.slice(0, 20);
  if (sel.length)
    lines.push(
      `Dosya yöneticisinde seçili (${files.selection.length}): ${sel.map(q).join(", ")}${files.selection.length > sel.length ? " …" : ""}`,
    );
  const tabs = editor.tabs.filter((t) => t.serverId === serverId);
  const active = tabs.find((t) => t.id === editor.activeId);
  if (active)
    lines.push(
      `Editörde etkin dosya: ${q(active.path)}${isDirty(active) ? " (kaydedilmemiş değişiklik var)" : ""}`,
    );
  const others = tabs.filter((t) => t !== active).map((t) => q(t.path));
  if (others.length) lines.push(`Editörde açık diğer dosyalar: ${others.slice(0, 10).join(", ")}`);
  const term = useTerm.getState().tabs.filter((t) => t.serverId === serverId).length;
  if (term) lines.push(`Açık terminal sekmesi: ${term}`);
  return lines.join("\n");
}

/** Carry out an assistant's app_action (navigation only; nothing runs on the server). */
export function runUiAction(e: Extract<AiEvent, { type: "uiAction" }>, qc: QueryClient) {
  const go = (p: PageId) => useUi.getState().go(p);
  // Act only for the server the user is on; a chat of another server must not steer this view.
  if (e.serverId !== useServers.getState().activeId) {
    toast.info("AI eylemi atlandı", "Eylem başka bir sunucu içindi.");
    return;
  }
  switch (e.action) {
    case "open_file":
      if (e.path) void openInEditor(e.serverId, e.path);
      break;
    case "open_folder":
      if (e.path) {
        useFiles.getState().setPath(e.serverId, e.path);
        go("files");
      }
      break;
    case "refresh_files":
      void qc.invalidateQueries({ queryKey: [e.serverId, "files"] });
      break;
    case "open_page":
      if (e.page) go(e.page as PageId);
      break;
    case "type_in_terminal":
      // Backend already refuses control characters; strip again so nothing but plain text is typed.
      if (e.command && ![...e.command].some(isControl)) {
        sendToTerminal(e.command, e.serverId);
        go("terminal");
        toast.info("Komut terminale yazıldı", "Çalıştırmak için Enter'a basın.");
      }
      break;
  }
}

/** Tools whose success changes remote files: the file manager refreshes after them. */
export const FILE_TOOLS = new Set(["create_file", "write_file", "create_directory", "transfer_file"]);
