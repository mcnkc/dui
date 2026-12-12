import { useState } from "react";
import { Button, Dialog, FormRow, Input, Switch, Textarea } from "@/components/ui";
import type { Snippet } from "@/types";

export interface SnippetDraft {
  id?: string;
  name: string;
  command: string;
  scoped: boolean;
  favorite: boolean;
}

export function snippetDraft(s?: Snippet): SnippetDraft {
  return s
    ? { id: s.id, name: s.name, command: s.command, scoped: !!s.serverId, favorite: s.favorite }
    : { name: "", command: "", scoped: false, favorite: false };
}

export function SnippetForm({
  initial,
  onClose,
  onSave,
}: {
  initial: SnippetDraft;
  onClose: () => void;
  onSave: (d: SnippetDraft) => Promise<void>;
}) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const ok = d.name.trim() && d.command.trim();
  const submit = async () => {
    setBusy(true);
    try {
      await onSave({ ...d, name: d.name.trim(), command: d.command.trim() });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={d.id ? "Parçacığı düzenle" : "Yeni komut parçacığı"}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" disabled={!ok} loading={busy} onClick={submit}>
            Kaydet
          </Button>
        </>
      }
    >
      <FormRow label="Ad">
        <Input
          autoFocus
          value={d.name}
          onChange={(e) => setD({ ...d, name: e.target.value })}
          placeholder="Disk kullanımı"
        />
      </FormRow>
      <FormRow label="Komut">
        <Textarea
          className="mono"
          rows={4}
          value={d.command}
          onChange={(e) => setD({ ...d, command: e.target.value })}
          placeholder="df -h"
        />
      </FormRow>
      <div className="flex items-center justify-between py-1">
        <span className="text-t2">Yalnızca bu sunucu</span>
        <Switch
          label="Yalnızca bu sunucu"
          checked={d.scoped}
          onCheckedChange={(v) => setD({ ...d, scoped: v })}
        />
      </div>
      <div className="flex items-center justify-between py-1">
        <span className="text-t2">Favori</span>
        <Switch label="Favori" checked={d.favorite} onCheckedChange={(v) => setD({ ...d, favorite: v })} />
      </div>
    </Dialog>
  );
}
