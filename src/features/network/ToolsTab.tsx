import { Play, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, Input, Select } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { errorMessage } from "@/lib/ipc";
import { networkApi } from "@/services/network";

type Run =
  | { state: "idle" }
  | { state: "running" }
  | { state: "done"; output: string }
  | { state: "error"; message: string };

/** Runs one tool at a time; cancel just ignores the late result (the server command finishes on its own). */
function useTool() {
  const [run, setRun] = useState<Run>({ state: "idle" });
  const seq = useRef(0);
  const start = async (fn: () => Promise<string>) => {
    const id = ++seq.current;
    setRun({ state: "running" });
    try {
      const output = await fn();
      if (id === seq.current) setRun({ state: "done", output: output.trim() || "(çıktı yok)" });
    } catch (e) {
      if (id === seq.current) setRun({ state: "error", message: errorMessage(e) });
    }
  };
  const cancel = () => {
    seq.current++;
    setRun({ state: "idle" });
  };
  return { run, start, cancel };
}

function ToolCard({
  title,
  hint,
  children,
  canRun,
  onRun,
  tool,
}: {
  title: string;
  hint: string;
  children: ReactNode;
  canRun: boolean;
  onRun: () => void;
  tool: ReturnType<typeof useTool>;
}) {
  const running = tool.run.state === "running";
  return (
    <div className="card">
      <div className="ch">
        <h2>{title}</h2>
        <span>{hint}</span>
      </div>
      <form
        className="mt-2 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (canRun && !running) onRun();
        }}
      >
        {children}
        {running ? (
          <Button icon={<X />} onClick={tool.cancel}>
            İptal
          </Button>
        ) : (
          <Button type="submit" variant="primary" icon={<Play />} disabled={!canRun}>
            Çalıştır
          </Button>
        )}
      </form>
      {running && <div className="skel mt-3 h-16" aria-busy="true" />}
      {tool.run.state === "done" && <pre className="pre mt-3 max-h-[320px]">{tool.run.output}</pre>}
      {tool.run.state === "error" && (
        <div className="mt-3 text-[12px] break-words text-err">{tool.run.message}</div>
      )}
    </div>
  );
}

const RECORDS = ["A", "AAAA", "MX", "TXT", "NS", "CNAME", "SOA", "PTR"];

export function ToolsTab() {
  const { serverId } = useActiveServer();
  const [pingHost, setPingHost] = useState("");
  const [count, setCount] = useState(4);
  const [traceHost, setTraceHost] = useState("");
  const [dnsHost, setDnsHost] = useState("");
  const [record, setRecord] = useState("A");
  const ping = useTool();
  const trace = useTool();
  const dns = useTool();
  if (!serverId) return null;
  return (
    <div className="flex flex-col gap-3 p-6">
      <div className="text-[12px] text-t3">
        Komutlar sunucu üzerinde çalışır; sonuçlar sunucunun ağ görünümünü yansıtır.
      </div>
      <ToolCard
        title="Ping"
        hint="ICMP erişilebilirlik"
        tool={ping}
        canRun={!!pingHost.trim()}
        onRun={() => void ping.start(() => networkApi.ping(serverId, pingHost.trim(), count))}
      >
        <Input
          className="flex-1"
          placeholder="örn. 1.1.1.1 veya example.com"
          aria-label="Ping hedefi"
          value={pingHost}
          onChange={(e) => setPingHost(e.target.value)}
        />
        <Select
          className="w-[110px]"
          aria-label="Paket sayısı"
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        >
          {[1, 4, 10, 20].map((n) => (
            <option key={n} value={n}>
              {n} paket
            </option>
          ))}
        </Select>
      </ToolCard>
      <ToolCard
        title="Traceroute"
        hint="en fazla 20 atlama · traceroute/tracepath"
        tool={trace}
        canRun={!!traceHost.trim()}
        onRun={() => void trace.start(() => networkApi.traceroute(serverId, traceHost.trim()))}
      >
        <Input
          className="flex-1"
          placeholder="örn. example.com"
          aria-label="Traceroute hedefi"
          value={traceHost}
          onChange={(e) => setTraceHost(e.target.value)}
        />
      </ToolCard>
      <ToolCard
        title="DNS sorgusu"
        hint="dig / nslookup / getent"
        tool={dns}
        canRun={!!dnsHost.trim()}
        onRun={() => void dns.start(() => networkApi.dns(serverId, dnsHost.trim(), record))}
      >
        <Input
          className="flex-1"
          placeholder="örn. example.com"
          aria-label="DNS adı"
          value={dnsHost}
          onChange={(e) => setDnsHost(e.target.value)}
        />
        <Select
          className="w-[110px]"
          aria-label="Kayıt türü"
          value={record}
          onChange={(e) => setRecord(e.target.value)}
        >
          {RECORDS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Select>
      </ToolCard>
    </div>
  );
}
