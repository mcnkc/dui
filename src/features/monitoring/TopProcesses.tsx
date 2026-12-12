import { useMemo } from "react";
import { useServerQuery } from "@/hooks/useServerQuery";
import { bytes } from "@/lib/format";
import { errorMessage } from "@/lib/ipc";
import { monitoringApi } from "@/services/monitoring";
import type { ProcessInfo } from "@/types";

const pct = (v: number) => `%${v.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;

function ProcList({
  title,
  list,
  metric,
}: {
  title: string;
  list: ProcessInfo[];
  metric: (p: ProcessInfo) => string;
}) {
  return (
    <div className="card">
      <h2>{title}</h2>
      {list.length === 0 && <div className="text-[12px] text-t3">Süreç yok</div>}
      {list.map((p) => (
        <div key={p.pid} className="row" title={p.args}>
          <span className="mono w-14 flex-none text-[12px] text-t3">{p.pid}</span>
          <span className="mono min-w-0 truncate">{p.command}</span>
          <span className="flex-none truncate text-[12px] text-t3">{p.user}</span>
          <span className="t tabular-nums">{metric(p)}</span>
        </div>
      ))}
    </div>
  );
}

export function TopProcesses() {
  const { data, isLoading, error } = useServerQuery(
    ["processes", "top"],
    (id) => monitoringApi.processes(id, 1000),
    { refetchInterval: 5_000 },
  );
  const byCpu = useMemo(() => [...(data ?? [])].sort((a, b) => b.cpu - a.cpu).slice(0, 8), [data]);
  const byMem = useMemo(() => [...(data ?? [])].sort((a, b) => b.rss - a.rss).slice(0, 8), [data]);
  if (isLoading)
    return (
      <div className="g2 mb-3">
        <div className="card skel h-[200px]" />
        <div className="card skel h-[200px]" />
      </div>
    );
  if (error)
    return <div className="card mb-3 text-[12px] text-t3">Süreçler alınamadı: {errorMessage(error)}</div>;
  return (
    <div className="g2 mb-3">
      <ProcList title="En çok CPU kullananlar" list={byCpu} metric={(p) => pct(p.cpu)} />
      <ProcList
        title="En çok bellek kullananlar"
        list={byMem}
        metric={(p) => `${bytes(p.rss)} · ${pct(p.mem)}`}
      />
    </div>
  );
}
