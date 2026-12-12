import {
  Archive,
  ArchiveRestore,
  Code2,
  Copy,
  Download,
  FilePlus,
  FileSearch,
  FolderInput,
  FolderOpen,
  FolderPlus,
  HardDrive,
  KeyRound,
  Link2,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCog,
} from "lucide-react";
import type { MenuEntry } from "@/components/ui";
import { openInEditor } from "@/features/editor/editorStore";
import type { FileEntry } from "@/types";
import type { FileDialog } from "./filesStore";
import { isArchive, isDirLike } from "./fileUtils";
import type { FileActions } from "./useFileActions";

const SEP: MenuEntry = { label: "", separator: true };

/** Context menu entries for the current selection (empty selection = directory background). */
export function buildFileMenu(
  sel: FileEntry[],
  a: FileActions,
  open: (d: FileDialog) => void,
  serverId: string,
): MenuEntry[] {
  if (sel.length === 0) {
    return [
      { label: "Yeni klasör", icon: <FolderPlus />, onSelect: () => open({ kind: "name", mode: "mkdir" }) },
      { label: "Yeni dosya", icon: <FilePlus />, onSelect: () => open({ kind: "name", mode: "touch" }) },
      SEP,
      { label: "Dosya yükle…", icon: <Upload />, onSelect: () => void a.pickUpload(false) },
      { label: "Klasör yükle…", icon: <Upload />, onSelect: () => void a.pickUpload(true) },
      SEP,
      { label: "Yenile", icon: <RefreshCw />, onSelect: () => void a.refresh() },
    ];
  }
  const one = sel.length === 1 ? sel[0] : null;
  const dir = one ? isDirLike(one) : false;
  const items: MenuEntry[] = [];
  if (one) {
    items.push({ label: "Aç", icon: <FolderOpen />, hint: "Enter", onSelect: () => a.openEntry(one) });
    if (!dir)
      items.push({
        label: "Editörde aç",
        icon: <Code2 />,
        onSelect: () => void openInEditor(serverId, one.path),
      });
  }
  items.push({ label: "İndir…", icon: <Download />, onSelect: () => void a.download(sel) });
  items.push(SEP);
  if (one)
    items.push({
      label: "Yeniden adlandır",
      icon: <Pencil />,
      hint: "F2",
      onSelect: () => open({ kind: "name", mode: "rename", entry: one }),
    });
  items.push(
    {
      label: "Taşı…",
      icon: <FolderInput />,
      onSelect: () => open({ kind: "moveCopy", entries: sel, copy: false }),
    },
    {
      label: "Kopyala…",
      icon: <Copy />,
      onSelect: () => open({ kind: "moveCopy", entries: sel, copy: true }),
    },
  );
  if (one)
    items.push({
      label: "Sembolik bağlantı oluştur",
      icon: <Link2 />,
      onSelect: () => open({ kind: "name", mode: "symlink", entry: one }),
    });
  items.push(SEP);
  items.push(
    { label: "İzinler (chmod)…", icon: <KeyRound />, onSelect: () => open({ kind: "chmod", entries: sel }) },
    { label: "Sahip (chown)…", icon: <UserCog />, onSelect: () => open({ kind: "chown", entries: sel }) },
    SEP,
    { label: "Sıkıştır…", icon: <Archive />, onSelect: () => open({ kind: "compress", entries: sel }) },
  );
  if (one && isArchive(one))
    items.push({ label: "Buraya çıkar", icon: <ArchiveRestore />, onSelect: () => void a.extract(one) });
  if (one && dir)
    items.push({ label: "Klasör boyutu", icon: <HardDrive />, onSelect: () => void a.dirSize(one) });
  if (one && !dir)
    items.push({
      label: "Sağlama toplamı…",
      icon: <ShieldCheck />,
      onSelect: () => open({ kind: "checksum", entry: one }),
    });
  if (one) {
    items.push(
      SEP,
      { label: "Yolu kopyala", icon: <FileSearch />, onSelect: () => void a.copyPath(one) },
      { label: "DUI AI'ya sor", icon: <Sparkles />, onSelect: () => void a.askAi(one) },
    );
  }
  items.push(SEP, {
    label: sel.length > 1 ? `${sel.length} öğeyi sil` : "Sil",
    icon: <Trash2 />,
    hint: "Del",
    danger: true,
    onSelect: () => void a.remove(sel),
  });
  return items;
}
