import { useState } from "react";
import { Button, Dialog, FormRow, Select, Switch } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { errorMessage } from "@/lib/ipc";
import { monitoringApi } from "@/services/monitoring";
import { toast } from "@/stores/toast";
import type { ProcessInfo } from "@/types";

export type Signal = "TERM" | "KILL" | "HUP";

const SIGNALS: Record<Signal, string> = {
  TERM: "TERM — düzgün kapanmasını iste",
  KILL: "KILL — anında sonlandır (kaydedilmemiş veri kaybolur)",
  HUP: "HUP — yeniden yükle / bağlantıyı kes",
};

/** Confirmation for sending a signal to a process, with optional sudo. */
export function KillDialog({
  proc,
  initial,
  onClose,
  onDone,
}: {
  proc: ProcessInfo;
  initial: Signal;
  onClose: () => void;
  onDone: () => void;
}) {
  const { serverId, server } = useActiveServer();
  const [signal, setSignal] = useState<Signal>(initial);
  const [sudo, setSudo] = useState(false);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!serverId) return;
    setBusy(true);
    try {
      await monitoringApi.kill(serverId, proc.pid, signal, sudo);
      toast.ok(`SIG${signal} gönderildi`, `${proc.command} (PID ${proc.pid})`);
      onDone();
      onClose();
    } catch (e) {
      toast.err("Sinyal gönderilemedi", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${proc.command} sürecine sinyal gönder`}
      description={`PID ${proc.pid} · kullanıcı ${proc.user}${server ? ` · ${server.name}` : ""}`}
      width={480}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="danger" loading={busy} onClick={send}>
            SIG{signal} gönder
          </Button>
        </>
      }
    >
      <div className="cmd mb-4">{proc.args || proc.command}</div>
      <FormRow label="Sinyal">
        <Select value={signal} onChange={(e) => setSignal(e.target.value as Signal)}>
          {(Object.keys(SIGNALS) as Signal[]).map((s) => (
            <option key={s} value={s}>
              {SIGNALS[s]}
            </option>
          ))}
        </Select>
      </FormRow>
      <div className="flex items-center justify-between gap-3 py-1">
        <div>
          <div className="text-t2">sudo ile gönder</div>
          <div className="text-[12px] text-t3">
            Başka bir kullanıcının sürecini sonlandırmak için gerekir.
          </div>
        </div>
        <Switch label="sudo ile gönder" checked={sudo} onCheckedChange={setSudo} />
      </div>
    </Dialog>
  );
}
