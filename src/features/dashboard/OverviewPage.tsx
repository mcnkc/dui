import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownUp,
  Cpu,
  FileCheck,
  Folder,
  HardDrive,
  MemoryStick,
  Plus,
  Rocket,
  Server,
  Terminal,
  type LucideIcon,
} from "lucide-react";
import { useMemo } from "react";
import { Button, EmptyState, LineChart, Spinner, timeLabel } from "@/components/ui";
import { ConnectGate } from "@/features/servers/ConnectGate";
import { useServerDialog } from "@/features/servers/serverDialog";
import { useServerMetrics } from "@/features/monitoring/MetricsPoller";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { bytes, duration, relativeTime } from "@/lib/format";
import { activityApi } from "@/services/general";
import { systemApi } from "@/services/system";
import { useUi } from "@/stores/ui";
import type { Metrics } from "@/types";

function Stat({
  icon: Icon,
  label,
  value,
  unit,
  sub,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  unit: string;
  sub?: string;
}) {
  return (
    <div className="card hov">
      <div className="lb">
        <Icon />
        {label}
      </div>
      <div className="big">
        {value}
        <small> {unit}</small>
      </div>
      {sub && <div className="dl">{sub}</div>}
    </div>
  );
}

const num = (v: number, d = 1) => v.toLocaleString("tr-TR", { maximumFractionDigits: d });

function StatGrid({ latest }: { latest?: Metrics }) {
  if (!latest) {
    return (
      <div className="stat-grid">
        {["İşlemci", "Bellek", "Disk", "Ağ"].map((l) => (
          <div key={l} className="card">
            <div className="lb">{l}</div>
            <div className="skel mt-3 h-7 w-24" />
          </div>
        ))}
      </div>
    );
  }
  const gb = (b: number) => b / 1024 ** 3;
  const net = (latest.netRxBps ?? 0) + (latest.netTxBps ?? 0);
  const netMb = net / 1024 ** 2;
  return (
    <div className="stat-grid">
      <Stat
        icon={Cpu}
        label="İşlemci"
        value={latest.cpuPercent == null ? "…" : num(latest.cpuPercent, 0)}
        unit="%"
        sub={`yük ${latest.load.map((l) => num(l, 2)).join(" · ")}`}
      />
      <Stat
        icon={MemoryStick}
        label="Bellek"
        value={num(gb(latest.memUsed))}
        unit={`/ ${num(gb(latest.memTotal), 0)} GB`}
        sub={latest.swapTotal ? `swap ${bytes(latest.swapUsed)} / ${bytes(latest.swapTotal)}` : "swap yok"}
      />
      <Stat
        icon={HardDrive}
        label="Disk"
        value={latest.diskTotal ? num((latest.diskUsed / latest.diskTotal) * 100, 0) : "—"}
        unit="%"
        sub={`${bytes(latest.diskUsed)} / ${bytes(latest.diskTotal)} · /`}
      />
      <Stat
        icon={ArrowDownUp}
        label="Ağ"
        value={latest.netRxBps == null ? "…" : num(netMb, 1)}
        unit="MB/s"
        sub={
          latest.netRxBps == null
            ? "ölçülüyor"
            : `↓ ${bytes(latest.netRxBps)}/s · ↑ ${bytes(latest.netTxBps)}/s`
        }
      />
    </div>
  );
}

function CpuChart({ history }: { history: Metrics[] }) {
  const data = useMemo(
    () =>
      history
        .filter((m) => m.cpuPercent != null)
        .map((m) => ({ ts: m.ts, cpu: Math.round((m.cpuPercent ?? 0) * 10) / 10 })),
    [history],
  );
  const peak = data.reduce((a, d) => Math.max(a, d.cpu), 0);
  const span = data.length > 1 ? (data[data.length - 1].ts - data[0].ts) / 1000 : 0;
  return (
    <div className="card mb-3">
      <div className="ch">
        <h2>CPU kullanımı</h2>
        <span>
          {data.length > 1 ? `son ${duration(span)} · en yüksek %${num(peak, 0)}` : "örnekler toplanıyor"}
        </span>
      </div>
      {data.length > 1 ? (
        <LineChart
          data={data}
          xKey="ts"
          series={[{ key: "cpu", label: "CPU" }]}
          yMax={100}
          formatY={(v) => `%${v}`}
          formatX={timeLabel}
        />
      ) : (
        <div className="grid h-[180px] place-items-center text-t3">
          <Spinner />
        </div>
      )}
    </div>
  );
}

function Services() {
  const go = useUi((s) => s.go);
  const { data, isLoading, error } = useServerQuery(["services"], systemApi.services, {
    refetchInterval: 30_000,
  });
  const list = useMemo(() => {
    if (!data) return [];
    const failed = data.filter((s) => s.active === "failed");
    const running = data.filter((s) => s.sub === "running" && s.enabled === "enabled");
    return [...failed, ...running].slice(0, 6);
  }, [data]);
  return (
    <div className="card">
      <div className="ch">
        <h2>Servisler</h2>
        <button className="text-[12px] text-t3 hover:text-t1" onClick={() => go("system")}>
          Tümü
        </button>
      </div>
      {isLoading && <div className="skel h-24" />}
      {error && <div className="text-[12px] text-t3">systemd servisleri okunamadı</div>}
      {list.map((s) => (
        <div key={s.name} className="row">
          <b className={cn("dot", s.active === "failed" && "err")} />
          <span className="mono truncate">{s.name.replace(/\.service$/, "")}</span>
          <span className="t">{s.active === "failed" ? "başarısız" : "çalışıyor"}</span>
        </div>
      ))}
      {data && list.length === 0 && <div className="text-[12px] text-t3">Etkin çalışan servis yok</div>}
    </div>
  );
}

const ACT_ICON: Record<string, LucideIcon> = {
  deploy: Rocket,
  files: Folder,
  command: Terminal,
  connection: Server,
  service: FileCheck,
};

function RecentActivity({ serverId }: { serverId: string }) {
  const { data = [] } = useQuery({
    queryKey: ["activity", serverId, "recent"],
    queryFn: () => activityApi.list(serverId, null, 6),
  });
  return (
    <div className="card">
      <h2>Son etkinlikler</h2>
      {data.length === 0 && <div className="text-[12px] text-t3">Henüz etkinlik yok</div>}
      {data.map((a) => {
        const Icon = ACT_ICON[a.category] ?? FileCheck;
        return (
          <div key={a.id} className="row">
            <Icon className="text-t3" />
            <span className="truncate">
              {a.action}
              {a.detail ? <span className="text-t3"> · {a.detail}</span> : null}
            </span>
            <span className="t">{relativeTime(a.ts)}</span>
          </div>
        );
      })}
    </div>
  );
}

function Overview() {
  const { server } = useActiveServer();
  const { history, latest } = useServerMetrics();
  const { data: info } = useServerQuery(["system-info"], systemApi.info, { staleTime: 60_000 });
  if (!server) return null;
  const sub = info
    ? `${info.distroName || info.distroId} · ${duration(latest?.uptimeSecs ?? info.uptimeSecs)} çalışıyor · ${info.cpuCores} vCPU · ${bytes(info.memTotal, 0)} RAM`
    : "Sistem bilgisi alınıyor…";
  return (
    <>
      <h1 className="title">Genel Bakış</h1>
      <div className="sub">{sub}</div>
      <StatGrid latest={latest} />
      <CpuChart history={history} />
      <div className="g2">
        <Services />
        <RecentActivity serverId={server.id} />
      </div>
    </>
  );
}

export default function OverviewPage() {
  const { servers, isLoading } = useActiveServer();
  const openNew = useServerDialog((s) => s.openNew);
  if (!isLoading && servers.length === 0) {
    return (
      <EmptyState
        icon={Server}
        title="DUI’ye hoş geldiniz"
        body="İlk Linux sunucunuzu ekleyin; dosyalar, terminal, süreçler ve DUI AI tek yerde."
        action={
          <Button variant="primary" icon={<Plus />} onClick={openNew}>
            Sunucu ekle
          </Button>
        }
      />
    );
  }
  return (
    <ConnectGate feature="Genel bakış">
      <Overview />
    </ConnectGate>
  );
}
