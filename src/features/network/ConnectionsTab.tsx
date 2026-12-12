import { ArrowLeftRight, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState, IconButton, Input, LoadingRows, Switch } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { networkApi } from "@/services/network";
import { matches, peerHost } from "./netUtils";

export function ConnectionsTab() {
  const [auto, setAuto] = useState(false);
  const [grouped, setGrouped] = useState(false);
  const [q, setQ] = useState("");
  const { data, isLoading, error, refetch, isFetching } = useServerQuery(
    ["net-connections"],
    networkApi.connections,
    { refetchInterval: auto ? 10_000 : false },
  );

  const rows = useMemo(
    () =>
      (data ?? []).filter((s) => matches(q.trim(), s.proto, s.local, s.localPort, s.peer, s.process, s.pid)),
    [data, q],
  );
  const groups = useMemo(() => {
    const m = new Map<string, { count: number; procs: Set<string> }>();
    for (const s of rows) {
      const k = peerHost(s.peer);
      const g = m.get(k) ?? { count: 0, procs: new Set<string>() };
      g.count++;
      if (s.process) g.procs.add(s.process);
      m.set(k, g);
    }
    return [...m.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [rows]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="toolbar">
        <Input
          className="w-[260px]"
          placeholder="Adres, port veya süreç ara…"
          aria-label="Filtre"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="text-[12px] text-t3">{data ? `${rows.length} kurulu bağlantı` : ""}</span>
        <label className="ml-auto flex items-center gap-2 text-[12px] text-t3">
          <Switch checked={grouped} onCheckedChange={setGrouped} label="Uç adrese göre grupla" />
          Gruplandır
        </label>
        <label className="flex items-center gap-2 text-[12px] text-t3">
          <Switch checked={auto} onCheckedChange={setAuto} label="10 saniyede bir yenile" />
          Otomatik (10 sn)
        </label>
        <IconButton label="Yenile" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className={cn(isFetching && "spin")} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {isLoading ? (
          <LoadingRows />
        ) : error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={ArrowLeftRight}
            title={data?.length ? "Eşleşen bağlantı yok" : "Kurulu bağlantı yok"}
          />
        ) : grouped ? (
          <table className="tbl">
            <thead>
              <tr>
                <th>Uç adres</th>
                <th>Bağlantı</th>
                <th>Süreçler</th>
              </tr>
            </thead>
            <tbody>
              {groups.map(([host, g]) => (
                <tr key={host}>
                  <td className="mono">{host}</td>
                  <td className="tabular-nums">{g.count}</td>
                  <td className="mono text-t3">{[...g.procs].join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Protokol</th>
                <th>Yerel</th>
                <th>Uç</th>
                <th>Durum</th>
                <th>Süreç</th>
                <th>PID</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s, i) => (
                <tr key={`${s.local}:${s.localPort}-${s.peer}-${i}`}>
                  <td className="mono text-t3">{s.proto}</td>
                  <td className="mono">
                    {s.local}:{s.localPort}
                  </td>
                  <td className="mono">{s.peer}</td>
                  <td className="text-t3">{s.state}</td>
                  <td className="mono">{s.process ?? <span className="text-t3">—</span>}</td>
                  <td className="mono text-t3 tabular-nums">{s.pid ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
