import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { percent } from "@/lib/format";
import { inTauri } from "@/lib/ipc";
import { settingsApi } from "@/services/general";
import { toast } from "@/stores/toast";
import type { DiskUsage, Metrics } from "@/types";
import { diskPct } from "./DiskList";

export interface HealthAlert {
  id: string;
  title: string;
  detail: string;
  value: number;
  limit: number;
}

function threshold(settings: Record<string, unknown> | undefined, key: string): number {
  const v = Number(settings?.[key]);
  return Number.isFinite(v) && v > 0 && v <= 100 ? v : 90;
}

export function computeAlerts(
  latest: Metrics | undefined,
  disks: DiskUsage[],
  t: { cpu: number; mem: number; disk: number },
): HealthAlert[] {
  const out: HealthAlert[] = [];
  if (!latest) return out;
  if (latest.cpuPercent != null && latest.cpuPercent >= t.cpu)
    out.push({
      id: "cpu",
      title: "CPU kullanımı yüksek",
      detail: `${percent(latest.cpuPercent)} (eşik ${percent(t.cpu)})`,
      value: latest.cpuPercent,
      limit: t.cpu,
    });
  if (latest.memTotal > 0) {
    const mem = (latest.memUsed / latest.memTotal) * 100;
    if (mem >= t.mem)
      out.push({
        id: "mem",
        title: "Bellek kullanımı yüksek",
        detail: `${percent(mem)} (eşik ${percent(t.mem)})`,
        value: mem,
        limit: t.mem,
      });
  }
  const mounts = disks.length
    ? disks.map((d) => ({ mount: d.mount, pct: diskPct(d) }))
    : latest.diskTotal
      ? [{ mount: "/", pct: (latest.diskUsed / latest.diskTotal) * 100 }]
      : [];
  for (const d of mounts)
    if (d.pct >= t.disk)
      out.push({
        id: `disk:${d.mount}`,
        title: `Disk doluluğu yüksek: ${d.mount}`,
        detail: `${percent(d.pct)} (eşik ${percent(t.disk)})`,
        value: d.pct,
        limit: t.disk,
      });
  return out;
}

/** Health alerts from the latest real sample + configured thresholds; toasts once per newly crossed threshold. */
export function useHealthAlerts(
  serverId: string | null,
  latest: Metrics | undefined,
  disks: DiskUsage[],
  notify = false,
) {
  const { data: settings } = useQuery({ queryKey: ["settings"], queryFn: settingsApi.all, enabled: inTauri });
  const cpu = threshold(settings, "alerts.cpu");
  const mem = threshold(settings, "alerts.mem");
  const disk = threshold(settings, "alerts.disk");
  const t = useMemo(() => ({ cpu, mem, disk }), [cpu, mem, disk]);
  const alerts = useMemo(() => computeAlerts(latest, disks, t), [latest, disks, t]);
  const seen = useRef<{ server: string | null; ids: Set<string> }>({ server: null, ids: new Set() });

  useEffect(() => {
    if (!notify) return;
    if (seen.current.server !== serverId) seen.current = { server: serverId, ids: new Set() };
    const now = new Set(alerts.map((a) => a.id));
    for (const a of alerts) if (!seen.current.ids.has(a.id)) toast.warn(a.title, a.detail);
    seen.current.ids = now;
  }, [alerts, serverId, notify]);

  return { alerts, thresholds: t };
}

export function HealthAlerts({
  alerts,
  thresholds,
  ready,
}: {
  alerts: HealthAlert[];
  thresholds: { cpu: number; mem: number; disk: number };
  ready: boolean;
}) {
  return (
    <div className="card">
      <div className="ch">
        <h2>Sağlık uyarıları</h2>
        <span>
          eşikler CPU {percent(thresholds.cpu)} · bellek {percent(thresholds.mem)} · disk{" "}
          {percent(thresholds.disk)}
        </span>
      </div>
      {!ready && <div className="text-[12px] text-t3">örnekler toplanıyor</div>}
      {ready && alerts.length === 0 && (
        <div className="row">
          <CheckCircle2 className="text-ok" />
          <span>Tüm ölçümler eşiklerin altında</span>
        </div>
      )}
      {alerts.map((a) => (
        <div key={a.id} className="row">
          <AlertTriangle className={a.value >= Math.min(100, a.limit + 5) ? "text-err" : "text-warn"} />
          <span className="truncate">{a.title}</span>
          <span className="t tabular-nums">{a.detail}</span>
        </div>
      ))}
    </div>
  );
}
