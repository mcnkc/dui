import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, RefreshCw, Shield, ShieldOff, Trash2 } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorState, IconButton, LoadingRows, Switch } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { networkApi } from "@/services/network";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import type { UfwRule } from "@/types";
import { UfwRuleForm } from "./UfwRuleForm";

const ACTION_CLS: Record<string, string> = { ALLOW: "ok", DENY: "err", REJECT: "err", LIMIT: "warn" };

function actionBadge(action: string) {
  const key = action.split(/\s+/)[0]?.toUpperCase() ?? "";
  return <span className={cn("badge", ACTION_CLS[key])}>{action}</span>;
}

export function FirewallTab() {
  const { serverId } = useActiveServer();
  const qc = useQueryClient();
  const { data, isLoading, error, refetch, isFetching } = useServerQuery(["ufw"], networkApi.ufwStatus);
  const [toggling, setToggling] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: [serverId, "ufw"] });

  const setEnabled = async (enabled: boolean) => {
    if (!serverId) return;
    const ok = await confirm(
      enabled
        ? {
            title: "Güvenlik duvarı etkinleştirilsin mi?",
            body: "Etkinleştirmeden önce SSH (OpenSSH / 22/tcp) otomatik olarak izinli listeye eklenir, böylece bağlantınız kesilmez. Diğer gelen bağlantılar kurallara göre engellenebilir.",
            confirmLabel: "Etkinleştir",
          }
        : {
            title: "Güvenlik duvarı devre dışı bırakılsın mı?",
            body: "Tüm UFW kuralları uygulanmayı bırakır ve sunucu korumasız kalabilir.",
            confirmLabel: "Devre dışı bırak",
            danger: true,
          },
    );
    if (!ok) return;
    setToggling(true);
    try {
      await networkApi.ufwSetEnabled(serverId, enabled);
      toast.ok(enabled ? "Güvenlik duvarı etkin" : "Güvenlik duvarı devre dışı");
    } catch (e) {
      toast.err("UFW durumu değiştirilemedi", errorMessage(e));
    } finally {
      setToggling(false);
      void refresh();
    }
  };

  const remove = async (r: UfwRule) => {
    if (!serverId) return;
    const ok = await confirm({
      title: `Kural #${r.number} silinsin mi?`,
      body: `${r.action} · ${r.to} ← ${r.from}${r.v6 ? " (v6)" : ""}`,
      confirmLabel: "Sil",
      danger: true,
    });
    if (!ok) return;
    try {
      await networkApi.ufwDelete(serverId, r.number);
      toast.ok("Kural silindi", `#${r.number}`);
    } catch (e) {
      toast.err("Kural silinemedi", errorMessage(e));
    }
    void refresh();
  };

  if (isLoading) return <LoadingRows />;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data || !serverId) return null;
  if (!data.installed)
    return (
      <EmptyState
        icon={ShieldOff}
        title="UFW kurulu değil"
        body="Bu sunucuda ufw bulunamadı. Güvenlik duvarını yönetmek için paket yöneticisiyle ufw kurun (ör. apt install ufw)."
      />
    );

  return (
    <div className="flex flex-col gap-3 p-6">
      <div className="card">
        <div className="flex items-center gap-3">
          <Shield className={data.active ? "text-ok" : "text-t3"} />
          <div className="min-w-0 flex-1">
            <div className="font-medium">UFW {data.active ? "etkin" : "devre dışı"}</div>
            <div className="text-[12px] text-t3">
              {data.active ? `${data.rules.length} kural uygulanıyor` : "Kurallar şu anda uygulanmıyor"}
            </div>
          </div>
          <IconButton label="Yenile" onClick={() => void refetch()} disabled={isFetching}>
            <RefreshCw className={cn(isFetching && "spin")} />
          </IconButton>
          <Switch
            checked={data.active}
            disabled={toggling}
            onCheckedChange={(v) => void setEnabled(v)}
            label="Güvenlik duvarını etkinleştir"
          />
        </div>
      </div>
      <div className="card">
        <h2>Kural ekle</h2>
        <UfwRuleForm serverId={serverId} onAdded={() => void refresh()} />
      </div>
      <div className="card p-0">
        <div className="ch px-5 pt-4 pb-2">
          <h2>Kurallar</h2>
          <span>{data.rules.length} kural</span>
        </div>
        {data.rules.length === 0 ? (
          <div className="px-5 pb-5 text-[12px] text-t3">
            {data.active ? "Tanımlı kural yok" : "Kurallar yalnızca UFW etkinken listelenir"}
          </div>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>#</th>
                <th>Hedef</th>
                <th>Eylem</th>
                <th>Kaynak</th>
                <th>IPv6</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.rules.map((r) => (
                <tr key={r.number}>
                  <td className="mono text-t3 tabular-nums">{r.number}</td>
                  <td className="mono">{r.to}</td>
                  <td>{actionBadge(r.action)}</td>
                  <td className="mono">{r.from}</td>
                  <td className="text-t3">{r.v6 ? "v6" : "—"}</td>
                  <td className="w-[1%]">
                    <IconButton label={`Kural #${r.number} sil`} onClick={() => void remove(r)}>
                      <Trash2 />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="card">
        <button
          className="flex items-center gap-2 text-[13px] text-t2 hover:text-t1"
          aria-expanded={showRaw}
          onClick={() => setShowRaw((v) => !v)}
        >
          <ChevronRight className={cn("transition-transform", showRaw && "rotate-90")} />
          Ham çıktı (ufw status)
        </button>
        {showRaw && <pre className="pre mt-3 max-h-[320px]">{data.raw.trim() || "(boş)"}</pre>}
      </div>
    </div>
  );
}
