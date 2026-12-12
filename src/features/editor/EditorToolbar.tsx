import { FolderOpen, RotateCcw, Save, Sparkles, WandSparkles } from "lucide-react";
import { useState } from "react";
import { Button, IconButton, Switch } from "@/components/ui";
import { isDirty, useEditor, type EditorTab } from "./editorStore";

interface Props {
  tab: EditorTab | undefined;
  saving: boolean;
  onQuickOpen: (path: string) => void;
  onSave: () => void;
  onFormat: () => void;
  onReload: () => void;
  onAskAi: () => void;
}

export function EditorToolbar({ tab, saving, onQuickOpen, onSave, onFormat, onReload, onAskAi }: Props) {
  const [path, setPath] = useState("");
  const backup = useEditor((s) => s.backup);
  const autosave = useEditor((s) => s.autosave);
  const setBackup = useEditor((s) => s.setBackup);
  const setAutosave = useEditor((s) => s.setAutosave);
  const editable = !!tab && !tab.binary;

  return (
    <div className="toolbar flex-wrap">
      <form
        className="flex min-w-[220px] flex-1 items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const p = path.trim();
          if (!p) return;
          onQuickOpen(p);
          setPath("");
        }}
      >
        <FolderOpen className="text-t3" />
        <input
          className="field mono h-7 max-w-[420px] text-[12px]"
          placeholder="Dosya aç: /etc/nginx/nginx.conf"
          aria-label="Yol ile dosya aç"
          value={path}
          spellCheck={false}
          onChange={(e) => setPath(e.target.value)}
        />
      </form>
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
