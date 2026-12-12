import { useQueryClient } from "@tanstack/react-query";
import { Cable, Info, Pencil, Play, Plus, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, EmptyState, ErrorState, IconButton, LoadingRows } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { networkApi } from "@/services/network";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import type { TunnelConfig, TunnelStatus } from "@/types";
import { describeTunnel, KIND_LABEL, KIND_LETTER } from "./netUtils";
import { TunnelDialog } from "./TunnelDialog";

function TunnelRow({
  cfg,
  st,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  cfg: TunnelConfig;
  st: TunnelStatus;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <tr>
      <td className="w-8">
        <b
          className={cn("dot", !st.running && "off", st.error && "err")}
          aria-label={st.running ? "çalışıyor" : "durdu"}
        />
      </td>
      <td>
        <span className="badge ac mr-2" title={KIND_LABEL[cfg.kind]}>
          {KIND_LETTER[cfg.kind]}
        </span>
        {cfg.name}
      </td>
      <td className="mono text-t2">{describeTunnel(cfg)}</td>
      <td className="text-t3 tabular-nums">
        {st.running ? `${st.activeConnections} etkin / ${st.totalConnections} toplam` : "—"}
      </td>
      <td className="text-t3">{cfg.autoStart ? "otomatik" : "elle"}</td>
      <td className="max-w-[260px] truncate text-err" title={st.error ?? undefined}>
        {st.error ?? ""}
      </td>
      <td className="w-[1%]">
        <div className="flex justify-end gap-1">
          <IconButton label={st.running ? "Durdur" : "Başlat"} disabled={busy} onClick={onToggle}>
            {st.running ? <Square /> : <Play />}
          </IconButton>
          <IconButton
            label={st.running ? "Düzenlemek için önce durdurun" : "Düzenle"}
            disabled={st.running}
            onClick={onEdit}
          >
            <Pencil />
          </IconButton>
          <IconButton label="Sil" onClick={onDelete}>
            <Trash2 />
          </IconButton>
        </div>
      </td>
    </tr>
  );
}

export function TunnelsTab() {
  const { serverId } = useActiveServer();
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useServerQuery(["tunnels"], networkApi.tunnels);
  const [dialog, setDialog] = useState<{ open: boolean; editing: TunnelConfig | null }>({
    open: false,
    editing: null,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ predicate: (q) => q.queryKey.includes("tunnels") });

  const toggle = async (cfg: TunnelConfig, running: boolean) => {
    setBusy(cfg.id);
    try {
      if (running) await networkApi.stopTunnel(cfg.id);
      else await networkApi.startTunnel(cfg.id);
    } catch (e) {
      toast.err(running ? "Tünel durdurulamadı" : "Tünel başlatılamadı", errorMessage(e));
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const remove = async (cfg: TunnelConfig) => {
    const ok = await confirm({
      title: `“${cfg.name}” tüneli silinsin mi?`,
      body: "Çalışıyorsa durdurulur ve yapılandırma kaldırılır.",
      confirmLabel: "Sil",
      danger: true,
    });
    if (!ok) return;
    try {
      await networkApi.deleteTunnel(cfg.id);
      toast.ok("Tünel silindi", cfg.name);
    } catch (e) {
      toast.err("Tünel silinemedi", errorMessage(e));
    }
    void refresh();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="toolbar">
        <Info className="flex-none text-t3" />
        <span className="min-w-0 flex-1 text-[12px] text-t3">
          Tüneller SSH oturumu üzerinden çalışır; bağlantı koptuğunda durur. “Otomatik başlat” açık olanlar
          yeniden bağlanınca kendiliğinden başlar.
        </span>
        <Button variant="primary" icon={<Plus />} onClick={() => setDialog({ open: true, editing: null })}>
          Yeni tünel
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {isLoading ? (
          <LoadingRows />
        ) : error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : !data?.length ? (
          <EmptyState
            icon={Cable}
            title="Tünel yok"
            body="Uzak bir veritabanına veya iç servise güvenli erişim için yerel, uzak ya da SOCKS5 tünel oluşturun."
          />
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th />
                <th>Ad</th>
                <th>Yönlendirme</th>
                <th>Bağlantılar</th>
                <th>Başlatma</th>
                <th>Hata</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.map(([cfg, st]) => (
                <TunnelRow
                  key={cfg.id}
                  cfg={cfg}
                  st={st}
                  busy={busy === cfg.id}
                  onToggle={() => void toggle(cfg, st.running)}
                  onEdit={() => setDialog({ open: true, editing: cfg })}
                  onDelete={() => void remove(cfg)}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
      {serverId && (
        <TunnelDialog
          serverId={serverId}
          open={dialog.open}
          editing={dialog.editing}
          onClose={() => setDialog({ open: false, editing: null })}
        />
      )}
    </div>
  );
}
