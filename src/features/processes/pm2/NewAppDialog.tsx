import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Button, Dialog, FormRow, IconButton, Input, Switch } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { errorMessage } from "@/lib/ipc";
import { pm2Api } from "@/services/pm2";
import { toast } from "@/stores/toast";
import type { NewPm2App } from "@/types";
import type { CommandOutput } from "./OutputDialog";
import { useInvalidatePm2 } from "./usePm2";

interface Form {
  name: string;
  script: string;
  cwd: string;
  args: string;
  interpreter: string;
  cluster: boolean;
  instances: string;
  watch: boolean;
  maxMemory: string;
  env: { k: string; v: string }[];
}

const EMPTY: Form = {
  name: "",
  script: "",
  cwd: "",
  args: "",
  interpreter: "",
  cluster: false,
  instances: "2",
  watch: false,
  maxMemory: "",
  env: [],
};
const opt = (s: string) => (s.trim() ? s.trim() : undefined);

function toApp(f: Form): NewPm2App {
  const env: Record<string, string> = {};
  for (const { k, v } of f.env) if (k.trim()) env[k.trim()] = v;
  return {
    name: f.name.trim(),
    script: f.script.trim(),
    cwd: opt(f.cwd),
    args: opt(f.args),
    interpreter: opt(f.interpreter),
    cluster: f.cluster,
    instances: f.cluster ? Math.max(1, Number(f.instances) || 1) : undefined,
    watch: f.watch,
    maxMemory: opt(f.maxMemory),
    env,
  };
}

export function NewAppDialog({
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
  const [f, setF] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const nameOk = /^[\w.-]+$/.test(f.name.trim());
  const ok = nameOk && f.script.trim() && (!f.cluster || Number(f.instances) >= 1);

  const submit = async () => {
    if (!serverId || !ok) return;
    setBusy(true);
    try {
      const out = await pm2Api.create(serverId, toApp(f));
      toast.ok(`${f.name.trim()} başlatıldı`);
      onOutput({ title: `pm2 start · ${f.name.trim()}`, text: out });
      setF(EMPTY);
      onClose();
    } catch (e) {
      toast.err("Uygulama başlatılamadı", errorMessage(e));
    } finally {
      setBusy(false);
      void invalidate();
    }
  };

  const setEnv = (i: number, patch: Partial<{ k: string; v: string }>) =>
    set(
      "env",
      f.env.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Yeni PM2 uygulaması"
      description="Uygulama pm2 start ile başlatılır; kalıcı olması için ardından pm2 save çalıştırın."
      width={560}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" disabled={!ok} loading={busy} onClick={submit}>
            Başlat
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-3">
        <FormRow label="Ad" hint={f.name && !nameOk ? "harf, rakam, . _ -" : undefined}>
          <Input autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="api" />
        </FormRow>
        <FormRow label="Betik">
          <Input
            className="mono"
            value={f.script}
            onChange={(e) => set("script", e.target.value)}
            placeholder="dist/server.js"
          />
        </FormRow>
        <FormRow label="Çalışma dizini">
          <Input
            className="mono"
            value={f.cwd}
            onChange={(e) => set("cwd", e.target.value)}
            placeholder="/srv/api"
          />
        </FormRow>
        <FormRow label="Yorumlayıcı" hint="isteğe bağlı">
          <Input
            className="mono"
            value={f.interpreter}
            onChange={(e) => set("interpreter", e.target.value)}
            placeholder="node"
          />
        </FormRow>
        <FormRow label="Argümanlar">
          <Input
            className="mono"
            value={f.args}
            onChange={(e) => set("args", e.target.value)}
            placeholder="--port 3000"
          />
        </FormRow>
        <FormRow label="Azami bellek" hint="ör. 512M">
          <Input
            className="mono"
            value={f.maxMemory}
            onChange={(e) => set("maxMemory", e.target.value)}
            placeholder="512M"
          />
        </FormRow>
      </div>
      <div className="flex items-center gap-3 py-2">
        <Switch label="Cluster modu" checked={f.cluster} onCheckedChange={(v) => set("cluster", v)} />
        <span className="text-t2">Cluster modu</span>
        {f.cluster && (
          <Input
            type="number"
            min={1}
            className="ml-auto w-24"
            aria-label="Örnek sayısı"
            value={f.instances}
            onChange={(e) => set("instances", e.target.value)}
          />
        )}
      </div>
      <div className="flex items-center gap-3 py-2">
        <Switch
          label="Dosya değişikliklerini izle"
          checked={f.watch}
          onCheckedChange={(v) => set("watch", v)}
        />
        <span className="text-t2">Dosya değişikliklerinde yeniden başlat (watch)</span>
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="label m-0">Ortam değişkenleri</span>
        <Button icon={<Plus />} onClick={() => set("env", [...f.env, { k: "", v: "" }])}>
          Ekle
        </Button>
      </div>
      {f.env.map((r, i) => (
        <div key={i} className="mt-2 flex items-center gap-2">
          <Input
            className="mono"
            aria-label="Anahtar"
            placeholder="NODE_ENV"
            value={r.k}
            onChange={(e) => setEnv(i, { k: e.target.value })}
          />
          <Input
            className="mono"
            aria-label="Değer"
            placeholder="production"
            value={r.v}
            onChange={(e) => setEnv(i, { v: e.target.value })}
          />
          <IconButton
            label="Değişkeni kaldır"
            onClick={() =>
              set(
                "env",
                f.env.filter((_, j) => j !== i),
              )
            }
          >
            <X />
          </IconButton>
        </div>
      ))}
    </Dialog>
  );
}
