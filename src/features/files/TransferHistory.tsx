import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui";
import { cn } from "@/lib/cn";
import { bytes, dateTime } from "@/lib/format";
import { transfersApi } from "@/services/files";
import { baseNameRemote } from "./fileUtils";

const STATUS: Record<string, { label: string; tone: string }> = {
  done: { label: "Tamamlandı", tone: "ok" },
  error: { label: "Hata", tone: "err" },
  cancelled: { label: "İptal edildi", tone: "" },
};

export function TransferHistory({ serverId }: { serverId: string }) {
  const q = useQuery({
    queryKey: ["transfer-history", serverId],
    queryFn: () => transfersApi.history(serverId),
  });
  if (q.isLoading) return <LoadingRows rows={3} />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data?.length)
    return <EmptyState icon={History} title="Aktarım geçmişi yok" className="!min-h-[120px]" />;
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Yön</th>
          <th className="w-full">Dosya</th>
          <th className="text-right">Boyut</th>
          <th>Durum</th>
          <th>Bitiş</th>
        </tr>
      </thead>
      <tbody>
        {q.data.map((r) => {
          const st = STATUS[r.status] ?? { label: r.status, tone: "" };
          return (
            <tr key={r.id}>
              <td className="text-[12px] text-t3">{r.direction === "upload" ? "Yükleme" : "İndirme"}</td>
              <td className="max-w-0">
                <div className="truncate" title={r.error ?? r.remotePath}>
                  {baseNameRemote(r.remotePath)}
                  <span className="mono ml-2 text-[11px] text-t3">{r.error ?? r.remotePath}</span>
                </div>
              </td>
              <td className="mono text-right text-[12px] text-t3">{bytes(r.size)}</td>
              <td>
                <span className={cn("badge", st.tone)}>{st.label}</span>
              </td>
              <td className="text-[12px] text-t3">{dateTime(r.finishedAt ?? r.startedAt)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
