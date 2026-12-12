import { Plus } from "lucide-react";
import { useState } from "react";
import { Button, Input, Select } from "@/components/ui";
import { errorMessage } from "@/lib/ipc";
import { networkApi } from "@/services/network";
import { toast } from "@/stores/toast";

const ACTIONS: [string, string][] = [
  ["allow", "İzin ver (allow)"],
  ["deny", "Engelle (deny)"],
  ["reject", "Reddet (reject)"],
  ["limit", "Sınırla (limit)"],
];

const PORT_RE = /^(\d{1,5}(:\d{1,5})?|[A-Za-z0-9 ]+)$/;
const FROM_RE = /^[0-9a-fA-F.:/]+$/;

export function UfwRuleForm({ serverId, onAdded }: { serverId: string; onAdded: () => void }) {
  const [action, setAction] = useState("allow");
  const [port, setPort] = useState("");
  const [proto, setProto] = useState("any");
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);

  const portOk = PORT_RE.test(port.trim());
  const fromOk = from.trim() === "" || FROM_RE.test(from.trim());
  const isApp = portOk && !/^\d/.test(port.trim());
  const rangeNeedsProto = port.includes(":") && proto === "any";
  const appWithFrom = isApp && from.trim() !== "";
  const valid = portOk && fromOk && !rangeNeedsProto && !appWithFrom;

  const submit = async () => {
    setBusy(true);
    try {
      await networkApi.ufwAdd(
        serverId,
        action,
        port.trim(),
        isApp || proto === "any" ? null : proto,
        from.trim() || null,
      );
      toast.ok("Kural eklendi", `${action} ${port.trim()}`);
      setPort("");
      setFrom("");
      onAdded();
    } catch (e) {
      toast.err("Kural eklenemedi", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy) void submit();
      }}
    >
      <Select
        className="w-[160px]"
        aria-label="Eylem"
        value={action}
        onChange={(e) => setAction(e.target.value)}
      >
        {ACTIONS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </Select>
      <Input
        className="w-[180px] font-mono"
        placeholder="443, 8000:8100 veya OpenSSH"
        aria-label="Port veya uygulama adı"
        value={port}
        onChange={(e) => setPort(e.target.value)}
      />
      <Select
        className="w-[100px]"
        aria-label="Protokol"
        value={proto}
        disabled={isApp}
        onChange={(e) => setProto(e.target.value)}
      >
        <option value="any">her ikisi</option>
        <option value="tcp">tcp</option>
        <option value="udp">udp</option>
      </Select>
      <Input
        className="w-[180px] font-mono"
        placeholder="Kaynak (isteğe bağlı)"
        aria-label="Kaynak adres"
        aria-invalid={!fromOk}
        value={from}
        onChange={(e) => setFrom(e.target.value)}
      />
      <Button type="submit" variant="primary" icon={<Plus />} loading={busy} disabled={!valid}>
        Kural ekle
      </Button>
      {!fromOk && <span className="text-[12px] text-err">Kaynak bir IP veya CIDR olmalı</span>}
      {rangeNeedsProto && <span className="text-[12px] text-warn">Port aralığı için tcp veya udp seçin</span>}
      {appWithFrom && (
        <span className="text-[12px] text-warn">Uygulama profili ile kaynak adres birlikte kullanılamaz</span>
      )}
    </form>
  );
}
