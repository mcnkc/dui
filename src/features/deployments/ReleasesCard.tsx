import { Layers, RotateCcw } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingRows } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { dateTime, relativeTime } from "@/lib/format";
import { deployApi } from "@/services/deploy";
import type { Deployment, DeploymentRelease } from "@/types";
import { previousRelease } from "./pipeline";

/** Release layout: release directories on the server, active one marked, rollback per row. */
export function ReleasesCard({
  d,
  running,
  onRollback,
}: {
  d: Deployment;
  running: boolean;
  onRollback: (target: DeploymentRelease, active: string | null) => void;
}) {
  const { data, isLoading, error, refetch } = useServerQuery(["deploy-releases", d.id], () =>
    deployApi.releases(d.id),
  );
  const prev = data ? previousRelease(data.releases, data.active) : null;

  return (
    <div className="card !p-0">
      <div className="ch px-5 pt-4 pb-2">
        <h2>Sürümler</h2>
        <span className="flex items-center gap-3">
          {data && `${data.releases.length} sürüm · en fazla ${d.keepReleases} + etkin saklanır`}
          {prev && (
            <Button
              icon={<RotateCcw />}
              disabled={running}
              onClick={() => onRollback(prev, data?.active ?? null)}
              title={`${prev.name} sürümüne dön`}
            >
              Önceki sürüme dön
            </Button>
          )}
        </span>
      </div>
      {isLoading && <LoadingRows rows={3} />}
      {error && <ErrorState className="!min-h-[140px]" error={error} onRetry={() => refetch()} />}
      {data && data.releases.length === 0 && (
        <EmptyState
          className="!min-h-[140px]"
          icon={Layers}
          title="Henüz sürüm yok"
          body={`İlk dağıtım ${d.directory}/releases altında bir sürüm oluşturur.`}
        />
      )}
      {data && data.releases.length > 0 && (
        <table className="tbl">
          <thead>
            <tr>
              <th>Sürüm</th>
              <th>Commit</th>
              <th>Oluşturuldu</th>
              <th>Durum</th>
              <th className="w-32" aria-label="İşlemler" />
            </tr>
          </thead>
          <tbody>
            {data.releases.map((r) => (
              <tr key={r.name} className={cn(r.active && "sel")}>
                <td className="mono">{r.name}</td>
                <td className="mono text-t2">{r.commit}</td>
                <td title={dateTime(r.createdAt)}>{relativeTime(r.createdAt)}</td>
                <td>
                  {r.active ? <span className="badge ok">etkin</span> : <span className="text-t3">—</span>}
                </td>
                <td>
                  {!r.active && (
                    <Button
                      icon={<RotateCcw />}
                      disabled={running}
                      onClick={() => onRollback(r, data.active)}
                      title={`current → ${r.name}`}
                    >
                      Bu sürüme dön
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && data.releases.length > 0 && !data.active && (
        <div className="px-5 py-3 text-[12px] text-warn">
          current bağlantısı bir sürümü göstermiyor; bir sürüm seçip etkinleştirebilirsiniz.
        </div>
      )}
    </div>
  );
}
