import { FileCode2, Play } from "lucide-react";
import { useState } from "react";
import { Button, Dialog, FormRow, Input } from "@/components/ui";
import { openInEditor } from "@/features/editor/editorStore";
import { useActiveServer } from "@/hooks/useActiveServer";
import { errorMessage } from "@/lib/ipc";
import { pm2Api } from "@/services/pm2";
import { toast } from "@/stores/toast";
import type { CommandOutput } from "./OutputDialog";
import { useInvalidatePm2 } from "./usePm2";

export function EcosystemDialog({
  open,
  onClose,
  onOutput,
}: {
  open: boolean;
  onClose: () => void;
  onOutput: (o: CommandOutput) => void;
}) {
  const { serverId } = useActiveServer();
  const invalidate = useInvalidatePm2();
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const p = path.trim();
  const valid = p.startsWith("/") || p.startsWith("~");

  const start = async () => {
    if (!serverId || !valid) return;
    setBusy(true);
    try {
      const out = await pm2Api.startEcosystem(serverId, p);
      toast.ok("Ecosystem başlatıldı");
      onOutput({ title: `pm2 start ${p}`, text: out });
      onClose();
    } catch (e) {
      toast.err("Ecosystem başlatılamadı", errorMessage(e));
    } finally {
      setBusy(false);
      void invalidate();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Ecosystem dosyası"
      description="ecosystem.config.js / .cjs / .json dosyasını düzenleyin veya içindeki uygulamaları başlatın."
      footer={
        <>
          <Button
            icon={<FileCode2 />}
            disabled={!valid || !serverId}
            onClick={() => {
              if (!serverId) return;
              onClose();
              void openInEditor(serverId, p);
            }}
          >
            Editörde aç
          </Button>
          <Button variant="primary" icon={<Play />} disabled={!valid} loading={busy} onClick={start}>
            Başlat
          </Button>
        </>
      }
    >
      <FormRow label="Dosya yolu" hint={p && !valid ? "mutlak yol girin" : undefined}>
        <Input
          autoFocus
          className="mono"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void start()}
          placeholder="/srv/app/ecosystem.config.js"
        />
      </FormRow>
    </Dialog>
  );
}
