import { useQuery } from "@tanstack/react-query";
import { History, RotateCcw, Sparkles } from "lucide-react";
import { useState } from "react";
import { Button, Dialog, EmptyState, ErrorState, LoadingRows } from "@/components/ui";
import { cn } from "@/lib/cn";
import { dateTime, duration, relativeTime } from "@/lib/format";
import { deployApi } from "@/services/deploy";
import type { DeploymentRun } from "@/types";
import { RUN_STATUS, runDuration, shortHash } from "./pipeline";

export function RunHistory({
  deploymentId,
  running,
  onRollback,
  onAnalyze,
}: {
  deploymentId: string;
  running: boolean;
  /** In-place layout only (release layout rolls back from the releases list). */
  onRollback?: (r: DeploymentRun) => void;
  onAnalyze: (r: DeploymentRun) => void;
}) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["deploy-runs", deploymentId],
    queryFn: () => deployApi.runs(deploymentId),
  });
  const [open, setOpen] = useState<DeploymentRun | null>(null);
  const latestOk = data?.find((r) => r.status === "success" && r.commitHash)?.id;

  return (
    <div className="card !p-0">
      <div className="ch px-5 pt-4 pb-2">
        <h2>Geçmiş</h2>
        <span>{data ? `${data.length} çalıştırma` : ""}</span>
      </div>
      {isLoading && <LoadingRows rows={3} />}
      {error && <ErrorState className="!min-h-[140px]" error={error} onRetry={() => refetch()} />}
      {data && data.length === 0 && (
        <EmptyState className="!min-h-[140px]" icon={History} title="Henüz dağıtım yapılmadı" />
      )}
      {data && data.length > 0 && (
        <table className="tbl">
          <thead>
            <tr>
              <th>Başlangıç</th>
              <th>Süre</th>
              <th>Durum</th>
              <th>Commit</th>
              <th className="w-28" aria-label="İşlemler" />
            </tr>
          </thead>
          <tbody>
            {data.map((r) => {
              const st = RUN_STATUS[r.status] ?? { label: r.status, cls: "" };
              const canRollback =
                !!onRollback && r.status === "success" && !!r.commitHash && r.id !== latestOk;
              return (
                <tr
                  key={r.id}
                  className={cn("cursor-pointer", open?.id === r.id && "sel")}
                  onClick={() => setOpen(r)}
                >
                  <td title={dateTime(r.startedAt)}>{relativeTime(r.startedAt)}</td>
                  <td className="tabular-nums text-t2">{r.finishedAt ? duration(runDuration(r)) : "—"}</td>
                  <td>
                    <span className={cn("badge", st.cls)}>{st.label}</span>
                  </td>
                  <td className="mono text-t2">{shortHash(r.commitHash)}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {canRollback && (
                      <Button
                        icon={<RotateCcw />}
                        disabled={running}
                        onClick={() => onRollback?.(r)}
                        title={`${shortHash(r.commitHash)} sürümüne geri dön`}
                      >
                        Geri al
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <Dialog
        open={!!open}
        onOpenChange={(o) => !o && setOpen(null)}
        title="Dağıtım günlüğü"
        description={
          open
            ? `${dateTime(open.startedAt)} · ${RUN_STATUS[open.status]?.label ?? open.status} · ${shortHash(open.commitHash)}`
            : undefined
        }
        width={820}
        footer={
          <>
            {open?.status === "failed" && (
              <Button
                icon={<Sparkles />}
                onClick={() => {
                  onAnalyze(open);
                  setOpen(null);
                }}
              >
                AI ile analiz et
              </Button>
            )}
            <Button onClick={() => setOpen(null)}>Kapat</Button>
          </>
        }
      >
        <pre className="pre max-h-[60vh]">{open?.log.trim() || "Günlük boş"}</pre>
      </Dialog>
    </div>
  );
}
