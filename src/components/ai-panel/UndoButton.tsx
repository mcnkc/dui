import { Undo2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";
import { AppError, errorMessage } from "@/lib/ipc";
import { relativeTime } from "@/lib/format";
import { aiApi } from "@/services/ai";
import { useAi } from "@/stores/ai";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import type { StepView } from "@/types";

/** "Geri al" for a finished AI step that changed a file: restores the locally kept previous state. */
export function UndoButton({ step }: { step: StepView }) {
  const [busy, setBusy] = useState(false);
  const b = step.backup;
  if (!b || step.status !== "done") return null;
  if (b.restoredAt) return <code>Geri alındı · {relativeTime(b.restoredAt)}</code>;
  if (!b.available) return null;

  const finish = (backup: NonNullable<StepView["backup"]>) => {
    useAi.getState().updateStep({ ...step, backup });
    toast.ok("Değişiklik geri alındı", b.path);
  };

  const run = async () => {
    const ok = await confirm({
      title: "AI değişikliği geri alınsın mı?",
      body: b.existed
        ? `${b.path} dosyası, AI yazmadan önceki içeriğine döndürülecek.`
        : `${b.path} dosyasını AI oluşturdu; geri alma bu dosyayı silecek.`,
      confirmLabel: "Geri al",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      finish(await aiApi.undo(b.id, false));
    } catch (e) {
      if (!(e instanceof AppError && e.kind === "conflict")) {
        toast.err("Geri alınamadı", errorMessage(e));
        return;
      }
      const force = await confirm({
        title: "Dosya AI'dan sonra değişmiş",
        body: `${errorMessage(e)}\n\nYine de geri alırsanız sonraki değişiklikler kaybolur; sunucudaki güncel sürüm aynı dizinde .dui-bak-… uzantılı bir kopya olarak saklanır.`,
        confirmLabel: "Yine de geri al",
        danger: true,
      });
      if (!force) return;
      try {
        finish(await aiApi.undo(b.id, true));
      } catch (e2) {
        toast.err("Geri alınamadı", errorMessage(e2));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1">
      <Button className="!h-7" icon={<Undo2 />} loading={busy} onClick={() => void run()}>
        Geri al
      </Button>
    </div>
  );
}
