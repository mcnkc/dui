import { useState } from "react";
import { Button, Input } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { bytes } from "@/lib/format";
import { errorMessage } from "@/lib/ipc";
import { pm2Api } from "@/services/pm2";
import { toast } from "@/stores/toast";
import type { Pm2App } from "@/types";
import { modeOf, uptimeOf } from "./Pm2Table";
import { useInvalidatePm2 } from "./usePm2";

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="grid grid-cols-[130px_1fr] gap-3 border-b border-ln py-2 last:border-0">
      <span className="text-t3">{label}</span>
      <span className="mono selectable break-all text-[12px] text-t1">{value || "—"}</span>
    </div>
  );
}

function Scale({ app }: { app: Pm2App }) {
  const { serverId } = useActiveServer();
  const invalidate = useInvalidatePm2();
  const [n, setN] = useState(String(app.instances ?? 1));
  const [busy, setBusy] = useState(false);
  const value = Number(n);
  const valid = Number.isInteger(value) && value >= 1 && value <= 128;
  const apply = async () => {
    if (!serverId || !valid) return;
    setBusy(true);
    try {
      await pm2Api.scale(serverId, app.name, value);
      toast.ok(`${app.name} ${value} örneğe ölçeklendi`);
    } catch (e) {
      toast.err("Ölçeklendirme başarısız", errorMessage(e));
    } finally {
      setBusy(false);
      void invalidate();
    }
  };
  return (
    <div className="card mt-3 p-4">
      <h2>Ölçek</h2>
      {app.execMode === "cluster" ? (
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={1}
            max={128}
            className="w-24"
            aria-label="Örnek sayısı"
            value={n}
            onChange={(e) => setN(e.target.value)}
          />
          <Button
            variant="primary"
            loading={busy}
            disabled={!valid || value === app.instances}
            onClick={apply}
          >
            Uygula
          </Button>
          <span className="text-[12px] text-t3">şu an {app.instances ?? "?"} örnek</span>
        </div>
      ) : (
        <div className="text-[12px] text-t3">
          Ölçeklendirme yalnızca cluster modunda çalışan uygulamalarda kullanılabilir. Bu uygulama fork
          modunda.
        </div>
      )}
    </div>
  );
}

export function Pm2Info({ app }: { app: Pm2App }) {
  return (
    <div className="p-4">
      <div className="card p-4 py-2">
        <Field label="Betik" value={app.script} />
        <Field label="Çalışma dizini" value={app.cwd} />
        <Field label="Yorumlayıcı" value={app.interpreter} />
        <Field label="Node sürümü" value={app.nodeVersion} />
        <Field label="Uygulama sürümü" value={app.version} />
        <Field label="PID" value={app.pid != null ? String(app.pid) : null} />
        <Field label="Mod" value={modeOf(app)} />
        <Field label="Bellek" value={app.status === "online" ? bytes(app.memory) : null} />
        <Field label="Çalışma süresi" value={uptimeOf(app)} />
        <Field label="İzleme (watch)" value={app.watch ? "açık" : "kapalı"} />
        <Field label="out günlüğü" value={app.outLog} />
        <Field label="err günlüğü" value={app.errLog} />
      </div>
      <Scale key={app.pmId} app={app} />
    </div>
  );
}
