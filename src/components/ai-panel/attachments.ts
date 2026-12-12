import { openInEditor } from "@/features/editor/editorStore";
import { useFiles } from "@/features/files/filesStore";
import { toast } from "@/stores/toast";
import { useUi, type PageId } from "@/stores/ui";
import type { AttachmentSource } from "@/types";

/** Go back to where an attachment came from: the file in the editor, a folder, or a page. */
export function openAttachmentSource(src: AttachmentSource | undefined) {
  if (!src) return;
  switch (src.kind) {
    case "file":
      void openInEditor(src.serverId, src.path);
      break;
    case "dir":
      useFiles.getState().setPath(src.serverId, src.path);
      useUi.getState().go("files");
      break;
    case "page":
      useUi.getState().go(src.page as PageId);
      break;
    default:
      toast.info("Kaynak açılamadı");
  }
}

/**
 * "Approve everything" phrasing in a message, e.g. "hepsini onayla", "her şeyi onayla",
 * "onay sormadan yap". Only a suggestion: the composer shows it as a chip the user can remove.
 */
const APPROVE_ALL_RE =
  /\b(hepsini|tümünü|tumunu|her ?şeyi|her ?seyi|bütün adımları|tüm adımları)\s+onayla|\bonay\s+(sorma|isteme|beklemeden)|\b(sormadan|onaysız)\s+(yap|çalıştır|uygula)|\bapprove\s+(all|everything)\b/i;

export const asksToApproveAll = (text: string) => APPROVE_ALL_RE.test(text.toLocaleLowerCase("tr"));
