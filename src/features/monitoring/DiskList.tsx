import { useMemo } from "react";
import { Meter } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { bytes, percent } from "@/lib/format";
import { errorMessage } from "@/lib/ipc";
import { systemApi } from "@/services/system";
import type { DiskUsage } from "@/types";

const PSEUDO = new Set(["tmpfs", "devtmpfs", "squashfs", "overlay", "efivarfs"]);

export function useDisks() {
  return useServerQuery(["disks"], systemApi.disks, { refetchInterval: 60_000 });
}

export const diskPct = (d: DiskUsage) => (d.size ? (d.used / d.size) * 100 : 0);

export function DiskList() {
  const { data, isLoading, error, refetch } = useDisks();
  const disks = useMemo(
    () =>
      (data?.[0] ?? []).filter((d) => !PSEUDO.has(d.fsType)).sort((a, b) => a.mount.localeCompare(b.mount)),
    [data],
  );
  return (
    <div className="card">
      <div className="ch">
        <h2>Diskler</h2>
        <span>{data ? `${disks.length} bağlama noktası` : ""}</span>
      </div>
      {isLoading && <div className="skel h-24" />}
      {error && (
        <div className="text-[12px] text-t3">
          Disk listesi alınamadı: {errorMessage(error)}{" "}
          <button className="underline hover:text-t1" onClick={() => void refetch()}>
            Tekrar dene
          </button>
        </div>
      )}
      {data && disks.length === 0 && (
        <div className="text-[12px] text-t3">Kalıcı dosya sistemi bulunamadı</div>
      )}
      <div className="flex flex-col gap-3">
        {disks.map((d) => (
          <div key={`${d.filesystem}-${d.mount}`}>
            <div className="mb-1 flex items-baseline gap-2 text-[12px]">
              <span className="mono truncate text-t1">{d.mount}</span>
              <span className="truncate text-t3">
                {d.filesystem} · {d.fsType}
              </span>
              <span className="ml-auto flex-none text-t3 tabular-nums">
                {bytes(d.used)} / {bytes(d.size)} · {percent(diskPct(d))}
              </span>
            </div>
            <Meter value={diskPct(d)} />
          </div>
        ))}
      </div>
    </div>
  );
}
