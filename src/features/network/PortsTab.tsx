import { RefreshCw, Radio } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState, IconButton, Input, LoadingRows } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { networkApi } from "@/services/network";
import { addressScope, matches } from "./netUtils";

const SCOPE = {
  public: { cls: "warn", label: "herkese açık" },
  local: { cls: "", label: "yalnız localhost" },
  specific: { cls: "ac", label: "belirli arayüz" },
} as const;

export function PortsTab() {
  const { data, isLoading, error, refetch, isFetching } = useServerQuery(
    ["net-listening"],
    networkApi.listening,
  );
  const [q, setQ] = useState("");
  const rows = useMemo(
    () =>
      (data ?? [])
        .filter((s) => matches(q.trim(), s.proto, s.local, s.localPort, s.process, s.pid))
        .sort((a, b) => a.localPort - b.localPort || a.proto.localeCompare(b.proto)),
    [data, q],
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="toolbar">
        <Input
          className="w-[260px]"
          placeholder="Port, adres veya süreç ara…"
          aria-label="Filtre"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="text-[12px] text-t3">{data ? `${rows.length} / ${data.length} soket` : ""}</span>
        <IconButton className="ml-auto" label="Yenile" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className={isFetching ? "spin" : undefined} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {isLoading ? (
          <LoadingRows />
        ) : error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Radio} title={data?.length ? "Eşleşen soket yok" : "Dinlenen port yok"} />
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Protokol</th>
                <th>Adres</th>
                <th>Port</th>
                <th>Erişim</th>
                <th>Süreç</th>
                <th>PID</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s, i) => {
                const scope = SCOPE[addressScope(s.local)];
                return (
                  <tr key={`${s.proto}-${s.local}-${s.localPort}-${i}`}>
                    <td className="mono text-t3">{s.proto}</td>
                    <td className="mono">{s.local}</td>
                    <td className="mono tabular-nums">{s.localPort}</td>
                    <td>
                      <span className={`badge ${scope.cls}`}>{scope.label}</span>
                    </td>
                    <td className="mono">{s.process ?? <span className="text-t3">—</span>}</td>
                    <td className="mono text-t3 tabular-nums">{s.pid ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
