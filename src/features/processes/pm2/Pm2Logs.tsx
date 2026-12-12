import { Download, Eraser, Radio, RefreshCw, ScrollText } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EmptyState, ErrorState, IconButton, Input, LoadingRows, Select, Switch } from "@/components/ui";
import { downloadText, stamp } from "@/features/terminal/util";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { monitoringApi } from "@/services/monitoring";
import { pm2Api } from "@/services/pm2";
import { toast } from "@/stores/toast";
import type { Pm2App } from "@/types";
import { usePm2Action } from "./usePm2";

type Kind = "all" | "out" | "err";
const CAP = 5000;
const KINDS: { id: Kind; label: string }[] = [
  { id: "all", label: "Tümü" },
  { id: "out", label: "out" },
  { id: "err", label: "err" },
];

function highlight(line: string, needle: string) {
  if (!needle) return line;
  const lower = line.toLocaleLowerCase("tr");
  const parts: ReactNode[] = [];
  let i = 0;
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, i)) {
    parts.push(
      line.slice(i, at),
      <mark key={at} className="rounded-sm bg-ac/30 text-t1">
        {line.slice(at, at + needle.length)}
      </mark>,
    );
    i = at + needle.length;
  }
  parts.push(line.slice(i));
  return parts;
}

export function Pm2Logs({ app }: { app: Pm2App }) {
  const { serverId } = useActiveServer();
  const runAction = usePm2Action();
  const [kind, setKind] = useState<Kind>("all");
  const [lines, setLines] = useState(200);
  const [q, setQ] = useState("");
  const [live, setLive] = useState(false);
  const [extra, setExtra] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const { data, isLoading, error, refetch, isFetching } = useServerQuery(
    ["pm2", "logs", app.name, kind, lines],
    (sid) => pm2Api.logs(sid, app.name, lines, kind),
  );

  useEffect(() => {
    if (!live || !serverId) return;
    let id: string | null = null;
    let cancelled = false;
    let carry = "";
    monitoringApi
      .stream(serverId, { kind: "pm2", name: app.name }, 0, (e) => {
        if (cancelled) return;
        if (e.type === "end") {
          setLive(false);
          toast.info("Canlı akış sona erdi", e.reason);
          return;
        }
        const parts = (carry + e.text).split("\n");
        carry = parts.pop() ?? "";
        if (parts.length) setExtra((prev) => [...prev, ...parts].slice(-CAP));
      })
      .then((sid) => {
        if (cancelled) void monitoringApi.stopStream(sid);
        else id = sid;
      })
      .catch((e) => {
        toast.err("Canlı akış başlatılamadı", errorMessage(e));
        setLive(false);
      });
    return () => {
      cancelled = true;
      if (id) void monitoringApi.stopStream(id);
    };
  }, [live, serverId, app.name]);

  const all = useMemo(() => {
    const base = (data ?? "").split("\n");
    if (base.length && !base[base.length - 1]) base.pop();
    return [...base, ...extra].slice(-CAP);
  }, [data, extra]);
  const needle = q.trim().toLocaleLowerCase("tr");
  const shown = useMemo(
    () => (needle ? all.filter((l) => l.toLocaleLowerCase("tr").includes(needle)) : all),
    [all, needle],
  );

  useEffect(() => {
    const el = box.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  }, [shown]);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [data]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="toolbar flex-wrap">
        <div className="flex rounded-lg border border-ln p-0.5" role="tablist" aria-label="Günlük türü">
          {KINDS.map((k) => (
            <button
              key={k.id}
              role="tab"
              aria-selected={kind === k.id}
              className={cn(
                "h-6 rounded-md px-2.5 text-[12px] text-t3 hover:text-t1",
                kind === k.id && "bg-s3 text-t1",
              )}
              onClick={() => {
                setKind(k.id);
                setExtra([]);
              }}
            >
              {k.label}
            </button>
          ))}
        </div>
        <Select
          className="h-7 w-28"
          aria-label="Satır sayısı"
          value={lines}
          onChange={(e) => {
            setLines(Number(e.target.value));
            setExtra([]);
          }}
        >
          {[100, 200, 500, 1000, 2000].map((n) => (
            <option key={n} value={n}>
              {n} satır
            </option>
          ))}
        </Select>
        <Input
          className="h-7 min-w-32 flex-1"
          placeholder="Süz"
          aria-label="Günlüklerde süz"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <label className="flex items-center gap-2 text-[12px] text-t2" title="pm2 logs akışı (out + err)">
          <Radio className={cn(live && "text-ac")} />
          Canlı
          <Switch label="Canlı akış" checked={live} onCheckedChange={setLive} />
        </label>
        <IconButton
          label="Yenile"
          onClick={() => {
            setExtra([]);
            void refetch();
          }}
        >
          <RefreshCw className={cn(isFetching && "spin")} />
        </IconButton>
        <IconButton
          label="Günlükleri indir"
          disabled={!all.length}
          onClick={() => downloadText(`pm2-${app.name}-${kind}-${stamp()}.log`, all.join("\n"))}
        >
          <Download />
        </IconButton>
        <IconButton
          label="Günlükleri temizle (flush)"
          onClick={async () => {
            if (!(await runAction(app, "flush"))) return;
            setExtra([]);
            void refetch();
          }}
        >
          <Eraser />
        </IconButton>
      </div>
      {isLoading && <LoadingRows />}
      {error && <ErrorState error={error} onRetry={() => void refetch()} />}
      {data != null && all.length === 0 && (
        <EmptyState
          icon={ScrollText}
          title="Günlük boş"
          body={live ? "Yeni satırlar bekleniyor…" : undefined}
        />
      )}
      {all.length > 0 && (
        <div
          ref={box}
          className="mono selectable min-h-0 flex-1 overflow-auto bg-bg px-4 py-3 text-[12px] leading-[18px] text-t2"
        >
          {shown.map((l, i) => (
            <div key={i} className="whitespace-pre-wrap break-all">
              {highlight(l, needle) || " "}
            </div>
          ))}
          {needle && shown.length === 0 && <div className="text-t3">“{q}” ile eşleşen satır yok</div>}
        </div>
      )}
      <div className="flex justify-between border-t border-ln px-4 py-1.5 text-[11px] text-t3">
        <span>{needle ? `${shown.length} / ${all.length} satır` : `${all.length} satır`}</span>
        {live && <span className="text-ac">canlı · out + err</span>}
      </div>
    </div>
  );
}
