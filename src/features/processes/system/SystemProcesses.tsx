import {
  ArrowDown,
  ArrowUp,
  Cpu,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  XCircle,
  Zap,
  RotateCcw,
} from "lucide-react";
import { useMemo, useState } from "react";
import { DropdownMenu, EmptyState, ErrorState, IconButton, Input, LoadingRows } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { bytes, duration } from "@/lib/format";
import { monitoringApi } from "@/services/monitoring";
import { useAi } from "@/stores/ai";
import { useUi } from "@/stores/ui";
import type { ProcessInfo } from "@/types";
import { KillDialog, type Signal } from "./KillDialog";

type SortKey = "pid" | "user" | "cpu" | "mem" | "rss" | "elapsedSecs" | "state" | "command";
const COLS: { key: SortKey; label: string; right?: boolean }[] = [
  { key: "pid", label: "PID", right: true },
  { key: "user", label: "Kullanıcı" },
  { key: "cpu", label: "CPU", right: true },
  { key: "mem", label: "Bellek", right: true },
  { key: "rss", label: "RSS", right: true },
  { key: "elapsedSecs", label: "Süre", right: true },
  { key: "state", label: "Durum" },
  { key: "command", label: "Komut" },
];

function askAi(p: ProcessInfo) {
  useAi.getState().setAttachment({
    label: `Süreç · ${p.command} (${p.pid})`,
    source: { kind: "page", page: "processes" },
    content: [
      `PID: ${p.pid} (üst PID ${p.ppid})`,
      `Kullanıcı: ${p.user}`,
      `CPU: %${p.cpu}, bellek: %${p.mem}, RSS: ${bytes(p.rss)}`,
      `Çalışma süresi: ${duration(p.elapsedSecs)}`,
      `Durum (ps stat): ${p.state}`,
      `Komut: ${p.args || p.command}`,
    ].join("\n"),
  });
  useUi.getState().setAiOpen(true);
}

export function SystemProcesses() {
  const [paused, setPaused] = useState(false);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "cpu", desc: true });
  const [kill, setKill] = useState<{ proc: ProcessInfo; signal: Signal } | null>(null);
  const { data, isLoading, error, refetch, isFetching } = useServerQuery(
    ["processes", 300],
    (sid) => monitoringApi.processes(sid, 300),
    {
      refetchInterval: paused ? false : 5000,
    },
  );

  const rows = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("tr");
    const list = (data ?? []).filter(
      (p) => !n || `${p.pid} ${p.user} ${p.command} ${p.args}`.toLocaleLowerCase("tr").includes(n),
    );
    const dir = sort.desc ? -1 : 1;
    return list.sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      return (
        (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "tr")) *
        dir
      );
    });
  }, [data, q, sort]);

  const toggleSort = (key: SortKey) =>
    setSort((s) =>
      s.key === key
        ? { key, desc: !s.desc }
        : { key, desc: key !== "user" && key !== "command" && key !== "state" },
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="toolbar">
        <Input
          className="h-7 max-w-72"
          placeholder="PID, kullanıcı veya komut ara"
          aria-label="Süreç ara"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="text-[12px] text-t3">{data ? `${rows.length} / ${data.length} süreç` : ""}</span>
        <div className="ml-auto flex items-center gap-0.5">
          <IconButton
            label={paused ? "Otomatik yenilemeyi sürdür" : "Otomatik yenilemeyi duraklat"}
            active={paused}
            onClick={() => setPaused((v) => !v)}
          >
            {paused ? <Play /> : <Pause />}
          </IconButton>
          <IconButton label="Yenile" onClick={() => void refetch()}>
            <RefreshCw className={cn(isFetching && "spin")} />
          </IconButton>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {isLoading && <LoadingRows rows={10} />}
        {error && <ErrorState error={error} onRetry={() => void refetch()} />}
        {data && rows.length === 0 && (
          <EmptyState icon={Cpu} title={data.length ? "Eşleşen süreç yok" : "Süreç listesi boş"} />
        )}
        {rows.length > 0 && (
          <table className="tbl">
            <thead>
              <tr>
                {COLS.map((c) => (
                  <th
                    key={c.key}
                    className={cn(c.right && "text-right")}
                    aria-sort={sort.key === c.key ? (sort.desc ? "descending" : "ascending") : "none"}
                  >
                    <button
                      className={cn(
                        "inline-flex items-center gap-1 hover:text-t1",
                        sort.key === c.key && "text-t1",
                      )}
                      onClick={() => toggleSort(c.key)}
                    >
                      {c.label}
                      {sort.key === c.key &&
                        (sort.desc ? <ArrowDown className="size-3!" /> : <ArrowUp className="size-3!" />)}
                    </button>
                  </th>
                ))}
                <th className="w-[1%]" aria-label="İşlemler" />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.pid}>
                  <td className="mono text-right text-t3">{p.pid}</td>
                  <td className="max-w-28 truncate text-t2">{p.user}</td>
                  <td className={cn("mono text-right", p.cpu >= 50 && "text-warn")}>
                    %{p.cpu.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}
                  </td>
                  <td className="mono text-right">
                    %{p.mem.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}
                  </td>
                  <td className="mono text-right text-t2">{bytes(p.rss)}</td>
                  <td className="mono text-right text-t2">{duration(p.elapsedSecs)}</td>
                  <td className="mono text-t3">{p.state}</td>
                  <td className="mono max-w-0 w-[40%] truncate text-[12px]" title={p.args || p.command}>
                    <span className="text-t1">{p.command}</span>
                    {p.args && p.args !== p.command && <span className="text-t3"> {p.args}</span>}
                  </td>
                  <td>
                    <DropdownMenu
                      trigger={
                        <IconButton label={`${p.command} (${p.pid}) işlemleri`}>
                          <MoreHorizontal />
                        </IconButton>
                      }
                      items={[
                        {
                          label: "Sonlandır (TERM)",
                          icon: <XCircle />,
                          onSelect: () => setKill({ proc: p, signal: "TERM" }),
                        },
                        {
                          label: "Yeniden yükle (HUP)",
                          icon: <RotateCcw />,
                          onSelect: () => setKill({ proc: p, signal: "HUP" }),
                        },
                        {
                          label: "Zorla öldür (KILL)",
                          icon: <Zap />,
                          danger: true,
                          onSelect: () => setKill({ proc: p, signal: "KILL" }),
                        },
                        { label: "", separator: true },
                        { label: "AI'ya sor", icon: <Sparkles />, onSelect: () => askAi(p) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {kill && (
        <KillDialog
          proc={kill.proc}
          initial={kill.signal}
          onClose={() => setKill(null)}
          onDone={() => void refetch()}
        />
      )}
    </div>
  );
}
