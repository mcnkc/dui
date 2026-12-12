import { RefreshCw, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Button, ErrorState, IconButton, Select } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { systemApi } from "@/services/system";
import { askAi } from "./shared";

const LINE_OPTIONS = [50, 100, 200, 500, 1000];

function Block({
  loading,
  error,
  text,
  onRetry,
  empty,
}: {
  loading: boolean;
  error: unknown;
  text?: string;
  onRetry: () => void;
  empty: string;
}) {
  if (loading) return <div className="skel h-32" />;
  if (error) return <ErrorState className="!min-h-0 py-6" error={error} onRetry={onRetry} />;
  return <pre className="pre max-h-[360px]">{text?.trim() || empty}</pre>;
}

/** Side panel: `systemctl status` + journal logs for one service. */
export function ServicePanel({ name, onClose }: { name: string; onClose: () => void }) {
  const [lines, setLines] = useState(100);
  const status = useServerQuery(["service", name, "status"], (id) => systemApi.serviceStatus(id, name));
  const logs = useServerQuery(["service", name, "logs", lines], (id) =>
    systemApi.serviceLogs(id, name, lines),
  );
  const label = name.replace(/\.service$/, "");

  const analyze = () => {
    const content = `$ systemctl status ${name}\n${status.data ?? "(alınamadı)"}\n\n$ journalctl -u ${name} -n ${lines}\n${logs.data ?? "(alınamadı)"}`;
    askAi(`${label} servisi · durum ve günlükler`, content);
  };

  return (
    <aside
      className="flex w-[480px] max-w-[50%] flex-none flex-col border-l border-ln bg-s0"
      aria-label={`${label} ayrıntıları`}
    >
      <div className="flex h-12 flex-none items-center gap-2 border-b border-ln px-4">
        <span className="mono min-w-0 flex-1 truncate text-t1">{label}</span>
        <Button icon={<Sparkles />} onClick={analyze} disabled={!status.data && !logs.data}>
          AI ile analiz et
        </Button>
        <IconButton label="Paneli kapat" onClick={onClose}>
          <X />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <div className="ch mb-2">
          <h2 className="text-[13px] font-medium">Durum</h2>
          <IconButton label="Durumu yenile" onClick={() => status.refetch()}>
            <RefreshCw className={cn(status.isFetching && "spin")} />
          </IconButton>
        </div>
        <Block
          loading={status.isLoading}
          error={status.error}
          text={status.data}
          onRetry={() => status.refetch()}
          empty="Durum çıktısı boş"
        />
        <div className="ch mt-5 mb-2">
          <h2 className="text-[13px] font-medium">Günlükler</h2>
          <div className="flex items-center gap-2">
            <Select
              className="!h-7 w-28"
              value={lines}
              onChange={(e) => setLines(Number(e.target.value))}
              aria-label="Satır sayısı"
            >
              {LINE_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n} satır
                </option>
              ))}
            </Select>
            <IconButton label="Günlükleri yenile" onClick={() => logs.refetch()}>
              <RefreshCw className={cn(logs.isFetching && "spin")} />
            </IconButton>
          </div>
        </div>
        <Block
          loading={logs.isLoading}
          error={logs.error}
          text={logs.data}
          onRetry={() => logs.refetch()}
          empty="Bu servis için günlük kaydı yok"
        />
      </div>
    </aside>
  );
}
