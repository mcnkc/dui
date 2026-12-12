import { Copy, Download, FileText, Sparkles } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Button, EmptyState, ErrorState, IconButton, Input, LoadingRows } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { errorMessage } from "@/lib/ipc";
import { monitoringApi } from "@/services/monitoring";
import { useAi } from "@/stores/ai";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import { LogControls } from "./LogControls";
import { LogViewer } from "./LogViewer";
import {
  DEFAULT_FORM,
  MAX_LINES,
  downloadText,
  sourceLabel,
  splitLines,
  toSource,
  type LogForm,
} from "./logUtils";
import { useLogStream } from "./useLogStream";

export function LogsTab() {
  const { serverId } = useActiveServer();
  const [form, setForm] = useState<LogForm>(DEFAULT_FORM);
  const [lines, setLines] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [live, setLive] = useState(false);
  const [streamNote, setStreamNote] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const reqId = useRef(0);

  const source = useMemo(() => toSource(form), [form]);

  const update = (patch: Partial<LogForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    // Changing the source (or initial line count) stops a running live stream.
    if (
      live &&
      ("kind" in patch || "unit" in patch || "path" in patch || "priority" in patch || "lines" in patch)
    )
      setLive(false);
  };

  useLogStream(serverId, live ? source : null, form.lines, {
    onReset: () => {
      reqId.current++;
      setLines([]);
      setError(null);
      setLoading(false);
      setStreamNote(null);
    },
    onLines: (batch) =>
      setLines((prev) => {
        const next = [...(prev ?? []), ...batch];
        return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
      }),
    onEnd: (reason) => {
      setStreamNote(reason);
      setLive(false);
    },
    onError: (msg) => {
      setError(new Error(msg));
      setLive(false);
    },
  });

  const query = async () => {
    if (!serverId || !source) return;
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    setStreamNote(null);
    try {
      const text = await monitoringApi.logs(serverId, source, form.lines, form.grep.trim() || undefined);
      if (id === reqId.current) setLines(splitLines(text));
    } catch (e) {
      if (id === reqId.current) setError(e);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  };

  const visible = useMemo(() => {
    if (!lines) return [];
    const q = filter.trim().toLowerCase();
    return q ? lines.filter((l) => l.toLowerCase().includes(q)) : lines;
  }, [lines, filter]);

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(visible.join("\n"));
      toast.ok("Kopyalandı", `${visible.length} satır panoya kopyalandı.`);
    } catch (e) {
      toast.err("Kopyalanamadı", errorMessage(e));
    }
  };

  const download = () => {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    downloadText(`dui-log-${stamp}.log`, visible.join("\n") + "\n");
  };

  const askAi = () => {
    const tail = visible.slice(-300);
    useAi.getState().setAttachment({
      label: `Günlük · ${sourceLabel(form)} (son ${tail.length} satır)`,
      content: tail.join("\n"),
      source: { kind: "page", page: "monitoring" },
    });
    useUi.getState().setAiOpen(true);
  };

  const hasLines = visible.length > 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <LogControls
        form={form}
        onChange={update}
        valid={!!source}
        loading={loading}
        live={live}
        onQuery={() => void query()}
        onToggleLive={() => setLive((v) => !v)}
      />
      <div className="toolbar">
        <Input
          className="w-[240px]"
          placeholder="Görünen satırlarda filtrele…"
          aria-label="İstemci tarafı filtre"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span className="text-[12px] text-t3">
          {lines
            ? `${visible.length.toLocaleString("tr-TR")} / ${lines.length.toLocaleString("tr-TR")} satır`
            : "Sorgu bekleniyor"}
          {live && " · canlı"}
          {streamNote && ` · akış: ${streamNote}`}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <IconButton label="Tümünü kopyala" disabled={!hasLines} onClick={() => void copyAll()}>
            <Copy />
          </IconButton>
          <IconButton label="İndir" disabled={!hasLines} onClick={download}>
            <Download />
          </IconButton>
          <Button icon={<Sparkles />} disabled={!hasLines} onClick={askAi}>
            AI ile analiz et
          </Button>
        </div>
      </div>
      {error ? (
        <ErrorState error={error} onRetry={live ? undefined : () => void query()} />
      ) : loading && !lines ? (
        <LoadingRows rows={10} />
      ) : !lines ? (
        <EmptyState
          icon={FileText}
          title="Günlükleri keşfedin"
          body="Bir kaynak seçin, ardından “Sorgula” ile son satırları alın veya “Canlı” ile akışı izleyin."
        />
      ) : lines.length === 0 && !live ? (
        <EmptyState
          icon={FileText}
          title="Kayıt bulunamadı"
          body="Bu kaynak ve filtreler için satır dönmedi."
        />
      ) : (
        <LogViewer lines={visible} filter={filter.trim()} live={live} />
      )}
    </div>
  );
}
