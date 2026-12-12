import { useState } from "react";
import { Button, Dialog, FormRow, Input, Select } from "@/components/ui";
import { describeSchedule, PRESETS, validateEntry } from "./cron";

export interface CronDraft {
  schedule: string;
  command: string;
}

export function CronEntryDialog({
  initial,
  onSave,
  onClose,
}: {
  initial: CronDraft | null;
  onSave: (d: CronDraft) => void;
  onClose: () => void;
}) {
  const [schedule, setSchedule] = useState(initial?.schedule ?? "*/5 * * * *");
  const [command, setCommand] = useState(initial?.command ?? "");
  const err = validateEntry(schedule, command);
  const desc = describeSchedule(schedule);
  const preset = PRESETS.find((p) => p.value === schedule.trim())?.value ?? "";
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={initial ? "Görevi düzenle" : "Yeni zamanlanmış görev"}
      description="Değişiklikler “Kaydet”e basana kadar sunucuya yazılmaz."
      width={560}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            disabled={!!err}
            onClick={() =>
              onSave({ schedule: schedule.trim().replace(/\s+/g, " "), command: command.trim() })
            }
          >
            {initial ? "Güncelle" : "Ekle"}
          </Button>
        </>
      }
    >
      <FormRow label="Hazır zamanlama">
        <Select value={preset} onChange={(e) => e.target.value && setSchedule(e.target.value)}>
          <option value="">Özel</option>
          {PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </Select>
      </FormRow>
      <FormRow label="Zamanlama" hint="dakika saat gün ay haftanın-günü">
        <Input
          className="mono"
          value={schedule}
          onChange={(e) => setSchedule(e.target.value)}
          placeholder="*/5 * * * *"
        />
      </FormRow>
      <div className="-mt-1 mb-3 text-[12px] text-t3">{desc ? `Çalışma: ${desc}` : "Özel zamanlama"}</div>
      <FormRow label="Komut">
        <Input
          className="mono"
          value={command}
          autoFocus
          onChange={(e) => setCommand(e.target.value)}
          placeholder="/usr/bin/backup.sh >> /var/log/backup.log 2>&1"
        />
      </FormRow>
      {err && (schedule || command) && <div className="text-[12px] text-err">{err}</div>}
    </Dialog>
  );
}
