import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Dialog, FormRow, Input, Select, Spinner, Switch } from "@/components/ui";
import { errorMessage } from "@/lib/ipc";
import { networkApi } from "@/services/network";
import { toast } from "@/stores/toast";
import type { TunnelConfig, TunnelKind } from "@/types";
import { KIND_LABEL, validPort } from "./netUtils";

interface Form {
  name: string;
  kind: TunnelKind;
  bindHost: string;
  bindPort: string;
  destHost: string;
  destPort: string;
  autoStart: boolean;
}

const EMPTY: Form = {
  name: "",
  kind: "local",
  bindHost: "127.0.0.1",
  bindPort: "",
  destHost: "127.0.0.1",
  destPort: "",
  autoStart: false,
};

function fromConfig(t: TunnelConfig): Form {
  return {
    name: t.name,
    kind: t.kind,
    bindHost: t.bindHost,
    bindPort: String(t.bindPort),
    destHost: t.destHost ?? "",
    destPort: t.destPort == null ? "" : String(t.destPort),
    autoStart: t.autoStart,
  };
}

type PortState = "idle" | "checking" | "free" | "busy" | "error";

/** Debounced check that the bind port is free (locally for -L/-D, on the server for -R). */
function usePortCheck(
  serverId: string,
  kind: TunnelKind,
  host: string,
  port: number,
  enabled: boolean,
): PortState {
  const [state, setState] = useState<PortState>("idle");
  useEffect(() => {
    if (!enabled || !validPort(port) || !host.trim()) {
      setState("idle");
      return;
    }
    let cancelled = false;
    setState("checking");
    const t = setTimeout(() => {
      networkApi
        .portCheck(serverId, kind, host.trim(), port)
        .then((free) => !cancelled && setState(free ? "free" : "busy"))
        .catch(() => !cancelled && setState("error"));
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [serverId, kind, host, port, enabled]);
  return state;
}

export function TunnelDialog({
  serverId,
  open,
  editing,
  onClose,
}: {
  serverId: string;
  open: boolean;
  editing: TunnelConfig | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setF(editing ? fromConfig(editing) : EMPTY);
  }, [open, editing]);
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));

  const bindPort = Number(f.bindPort);
  const destPort = Number(f.destPort);
  const dynamic = f.kind === "dynamic";
  const unchangedBind =
    !!editing && editing.kind === f.kind && editing.bindHost === f.bindHost && editing.bindPort === bindPort;
  const port = usePortCheck(serverId, f.kind, f.bindHost, bindPort, open && !unchangedBind);
  const valid =
    f.name.trim() !== "" &&
    f.bindHost.trim() !== "" &&
    validPort(bindPort) &&
    (dynamic || (f.destHost.trim() !== "" && validPort(destPort)));

  const save = async () => {
    setSaving(true);
    try {
      await networkApi.saveTunnel({
        id: editing?.id ?? "",
        serverId,
        name: f.name.trim(),
        kind: f.kind,
        bindHost: f.bindHost.trim(),
        bindPort,
        destHost: dynamic ? null : f.destHost.trim(),
        destPort: dynamic ? null : destPort,
        autoStart: f.autoStart,
        createdAt: editing?.createdAt ?? "",
      });
      await qc.invalidateQueries({ predicate: (q) => q.queryKey.includes("tunnels") });
      toast.ok(editing ? "Tünel güncellendi" : "Tünel oluşturuldu", f.name.trim());
      onClose();
    } catch (e) {
      toast.err("Tünel kaydedilemedi", errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={editing ? "Tüneli düzenle" : "Yeni tünel"}
      description="SSH bağlantısı üzerinden port yönlendirme."
      width={520}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" loading={saving} disabled={!valid} onClick={() => void save()}>
            Kaydet
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !saving) void save();
        }}
      >
        <FormRow label="Ad">
          <Input
            autoFocus
            value={f.name}
            placeholder="PostgreSQL"
            onChange={(e) => set({ name: e.target.value })}
          />
        </FormRow>
        <FormRow
          label="Tür"
          hint={
            f.kind === "local"
              ? "yerel port → sunucudan hedef"
              : f.kind === "remote"
                ? "sunucu portu → bu bilgisayardan hedef"
                : "yerel SOCKS5 vekil sunucusu"
          }
        >
          <Select value={f.kind} onChange={(e) => set({ kind: e.target.value as TunnelKind })}>
            {(Object.keys(KIND_LABEL) as TunnelKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </Select>
        </FormRow>
        <div className="grid grid-cols-[1fr_120px] gap-3">
          <FormRow label={f.kind === "remote" ? "Sunucuda dinlenecek adres" : "Yerel adres"}>
            <Input
              className="font-mono"
              value={f.bindHost}
              onChange={(e) => set({ bindHost: e.target.value })}
            />
          </FormRow>
          <FormRow label="Port">
            <Input
              className="font-mono"
              inputMode="numeric"
              value={f.bindPort}
              placeholder="5433"
              onChange={(e) => set({ bindPort: e.target.value.replace(/\D/g, "") })}
            />
          </FormRow>
        </div>
        <div className="-mt-1 mb-3 flex h-4 items-center gap-1.5 text-[12px]" aria-live="polite">
          {port === "checking" && <Spinner className="size-3" />}
          {port === "busy" && (
            <span className="flex items-center gap-1.5 text-warn">
              <AlertTriangle className="size-3.5" />
              Port kullanımda
            </span>
          )}
          {port === "free" && (
            <span className="flex items-center gap-1.5 text-t3">
              <Check className="size-3.5" />
              Port boş
            </span>
          )}
          {port === "error" && <span className="text-t3">Port denetlenemedi</span>}
        </div>
        {!dynamic && (
          <div className="grid grid-cols-[1fr_120px] gap-3">
            <FormRow
              label={f.kind === "remote" ? "Hedef adres (bu bilgisayardan)" : "Hedef adres (sunucudan)"}
            >
              <Input
                className="font-mono"
                value={f.destHost}
                onChange={(e) => set({ destHost: e.target.value })}
              />
            </FormRow>
            <FormRow label="Hedef port">
              <Input
                className="font-mono"
                inputMode="numeric"
                value={f.destPort}
                placeholder="5432"
                onChange={(e) => set({ destPort: e.target.value.replace(/\D/g, "") })}
              />
            </FormRow>
          </div>
        )}
        <label className="flex items-center gap-3 text-[13px]">
          <Switch
            checked={f.autoStart}
            onCheckedChange={(autoStart) => set({ autoStart })}
            label="Otomatik başlat"
          />
          Bağlanınca otomatik başlat
        </label>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
