import {
  ArrowDownUp,
  ArrowUp,
  Download,
  Archive,
  ArchiveX,
  Eye,
  EyeOff,
  FilePlus,
  FolderPlus,
  PanelLeft,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import { DropdownMenu, IconButton } from "@/components/ui";
import type { FileEntry } from "@/types";
import { useFiles } from "./filesStore";
import { PathBar } from "./PathBar";
import type { FileActions } from "./useFileActions";

interface Props {
  cwd: string;
  serverId: string;
  selected: FileEntry[];
  refreshing: boolean;
  actions: FileActions;
  onNavigate: (path: string) => void;
  onUp: () => void;
}

export function FilesToolbar({ cwd, serverId, selected, refreshing, actions, onNavigate, onUp }: Props) {
  const s = useFiles();
  return (
    <div className="toolbar gap-1.5">
      <IconButton label="Üst dizin (Backspace)" disabled={cwd === "/"} onClick={onUp}>
        <ArrowUp />
      </IconButton>
      <IconButton label="Yenile" onClick={() => void actions.refresh()}>
        <RefreshCw className={refreshing ? "spin" : undefined} />
      </IconButton>
      <PathBar path={cwd} historyKey={`remote:${serverId}`} onNavigate={onNavigate} />
      <IconButton label="Yeni klasör" onClick={() => s.openDialog({ kind: "name", mode: "mkdir" })}>
        <FolderPlus />
      </IconButton>
      <IconButton label="Yeni dosya" onClick={() => s.openDialog({ kind: "name", mode: "touch" })}>
        <FilePlus />
      </IconButton>
      <DropdownMenu
        trigger={
          <IconButton label="Yükle">
            <Upload />
          </IconButton>
        }
        items={[
          { label: "Dosya yükle…", icon: <Upload />, onSelect: () => void actions.pickUpload(false) },
          { label: "Klasör yükle…", icon: <FolderPlus />, onSelect: () => void actions.pickUpload(true) },
        ]}
      />
      <IconButton
        label="Seçilenleri indir"
        disabled={!selected.length}
        onClick={() => void actions.download(selected)}
      >
        <Download />
      </IconButton>
      <span className="mx-1 h-5 w-px bg-ln" aria-hidden />
      <IconButton
        label={s.showHidden ? "Gizli dosyaları gizle" : "Gizli dosyaları göster"}
        active={s.showHidden}
        onClick={() => s.setShowHidden(!s.showHidden)}
      >
        {s.showHidden ? <Eye /> : <EyeOff />}
      </IconButton>
      <IconButton
        label={
          s.showBackups
            ? "DUI yedeklerini gizle (.dui-bak, .dui-part)"
            : "DUI yedeklerini göster (.dui-bak, .dui-part)"
        }
        active={s.showBackups}
        onClick={() => s.setShowBackups(!s.showBackups)}
      >
        {s.showBackups ? <Archive /> : <ArchiveX />}
      </IconButton>
      <IconButton label="Ara" active={s.searchOpen} onClick={() => s.setSearchOpen(!s.searchOpen)}>
        <Search />
      </IconButton>
      <IconButton
        label="Yerel paneli göster"
        active={s.localOpen}
        onClick={() => s.setLocalOpen(!s.localOpen)}
      >
        <PanelLeft />
      </IconButton>
      <IconButton
        label="Aktarımlar"
        active={s.transfersOpen}
        onClick={() => s.setTransfersOpen(!s.transfersOpen)}
      >
        <ArrowDownUp />
      </IconButton>
    </div>
  );
}
