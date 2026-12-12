import { Eye, EyeOff, Variable } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState, IconButton, Input, LoadingRows } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { pm2Api } from "@/services/pm2";
import type { Pm2App } from "@/types";

/** Environment of a PM2 process; values masked until revealed. */
export function Pm2Env({ app }: { app: Pm2App }) {
  const { data, isLoading, error, refetch } = useServerQuery(["pm2", "env", app.pmId], (sid) =>
    pm2Api.env(sid, app.pmId),
  );
  const [revealAll, setRevealAll] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("tr");
    return Object.entries(data ?? {}).filter(([k]) => !n || k.toLocaleLowerCase("tr").includes(n));
  }, [data, q]);

  if (isLoading) return <LoadingRows />;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data || Object.keys(data).length === 0)
    return <EmptyState icon={Variable} title="Ortam değişkeni yok" />;

  const toggle = (k: string) =>
    setRevealed((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="toolbar">
        <Input
          className="h-7"
          placeholder="Değişken ara"
          aria-label="Değişken ara"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <IconButton
          label={revealAll ? "Tüm değerleri gizle" : "Tüm değerleri göster"}
          active={revealAll}
          onClick={() => setRevealAll((v) => !v)}
        >
          {revealAll ? <EyeOff /> : <Eye />}
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="tbl">
          <tbody>
            {rows.map(([k, v]) => {
              const show = revealAll || revealed.has(k);
              return (
                <tr key={k}>
                  <td className="mono w-[40%] max-w-0 truncate text-[12px] text-t2" title={k}>
                    {k}
                  </td>
                  <td className="mono selectable max-w-0 truncate text-[12px]" title={show ? v : undefined}>
                    {show ? (
                      v || <span className="text-t3">(boş)</span>
                    ) : (
                      <span className="text-t3">••••••••</span>
                    )}
                  </td>
                  <td className="w-[1%]">
                    <IconButton
                      label={show ? `${k} değerini gizle` : `${k} değerini göster`}
                      className="size-6"
                      onClick={() => toggle(k)}
                      disabled={revealAll}
                    >
                      {show ? <EyeOff /> : <Eye />}
                    </IconButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
