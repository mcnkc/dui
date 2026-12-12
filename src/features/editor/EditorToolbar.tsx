import { RotateCcw, Save, Sparkles, WandSparkles } from "lucide-react";
import { Button, IconButton, Switch } from "@/components/ui";
import { PathBar } from "@/features/files/PathBar";
import { isDirty, useEditor, type EditorTab } from "./editorStore";

interface Props {
  tab: EditorTab | undefined;
  saving: boolean;
  serverId: string | null;
  onQuickOpen: (path: string) => void;
  /** a directory breadcrumb was clicked: show it in the file manager */
  onOpenDir: (dir: string) => void;
  onSave: () => void;
  onFormat: () => void;
  onReload: () => void;
  onAskAi: () => void;
}

export function EditorToolbar({
  tab,
  serverId,
  saving,
  onQuickOpen,
  onOpenDir,
  onSave,
  onFormat,
  onReload,
  onAskAi,
}: Props) {
  const backup = useEditor((s) => s.backup);
  const autosave = useEditor((s) => s.autosave);
  const setBackup = useEditor((s) => s.setBackup);
  const setAutosave = useEditor((s) => s.setAutosave);
  const editable = !!tab && !tab.binary;

  return (
    <div className="toolbar flex-wrap">
      <div className="flex min-w-[260px] flex-1">
        <PathBar
          path={tab?.path ?? ""}
          lastIsFile
          historyKey={serverId ? `editor:${serverId}` : undefined}
          placeholder="Açmak için dosya yolu yazın, örn. /etc/nginx/nginx.conf"
          onNavigate={onOpenDir}
          onSubmit={onQuickOpen}
        />
      </div>
      <label className="flex items-center gap-2 text-[12px] text-t3">
        <Switch checked={backup} onCheckedChange={setBackup} label="Kaydetmeden önce yedekle" />
        Kaydetmeden önce yedekle
      </label>
      <label className="flex items-center gap-2 text-[12px] text-t3">
        <Switch checked={autosave} onCheckedChange={setAutosave} label="Otomatik kaydet" />
        Otomatik kaydet
      </label>
      <IconButton label="Biçimlendir (JSON / dil biçimlendiricisi)" disabled={!editable} onClick={onFormat}>
        <WandSparkles />
      </IconButton>
      <IconButton label="Sunucudan yeniden yükle" disabled={!tab} onClick={onReload}>
        <RotateCcw />
      </IconButton>
      <IconButton label="DUI AI'ya sor" disabled={!editable} onClick={onAskAi}>
        <Sparkles />
      </IconButton>
      <Button
        variant="primary"
        icon={<Save />}
        loading={saving}
        disabled={!editable || !isDirty(tab)}
        onClick={onSave}
        title="Kaydet (Ctrl+S)"
      >
        Kaydet
      </Button>
    </div>
  );
}
