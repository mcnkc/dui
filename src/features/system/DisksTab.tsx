import { HardDrive, RefreshCw } from "lucide-react";
import { Fragment } from "react";
import { EmptyState, ErrorState, IconButton, LoadingRows, Meter } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { bytes, percent } from "@/lib/format";
import { systemApi, type BlockDevice } from "@/services/system";
import type { DiskUsage } from "@/types";

const TYPE_LABEL: Record<string, string> = {
  disk: "disk",
  part: "bölüm",
  lvm: "LVM",
  crypt: "şifreli",
  rom: "ROM",
  loop: "loop",
  raid1: "RAID1",
};

const size = (s: number | string) =>
  typeof s === "number" ? bytes(s) : /^\d+$/.test(s) ? bytes(Number(s)) : s;

function UsageTable({ list }: { list: DiskUsage[] }) {
  if (!list.length) return <EmptyState title="Bağlı dosya sistemi bulunamadı" />;
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Bağlama noktası</th>
          <th>Dosya sistemi</th>
          <th>Tür</th>
          <th className="w-[220px]">Kullanım</th>
          <th className="text-right">Boyut</th>
          <th className="text-right">Kullanılan</th>
          <th className="text-right">Boş</th>
        </tr>
      </thead>
      <tbody>
        {list.map((d) => {
          const pct = d.size ? (d.used / d.size) * 100 : 0;
          return (
            <tr key={`${d.filesystem}:${d.mount}`}>
              <td className="mono text-t1">{d.mount}</td>
              <td className="mono max-w-[220px] truncate text-t3">{d.filesystem}</td>
              <td className="text-t3">{d.fsType}</td>
              <td>
                <span className="flex items-center gap-3">
                  <span className="flex-1">
                    <Meter value={pct} />
                  </span>
                  <span
                    className={cn(
                      "w-10 text-right tabular-nums text-t2",
                      pct >= 90 && "text-err",
                      pct >= 75 && pct < 90 && "text-warn",
                    )}
                  >
                    {percent(pct)}
                  </span>
                </span>
              </td>
              <td className="text-right tabular-nums">{bytes(d.size)}</td>
              <td className="text-right tabular-nums text-t2">{bytes(d.used)}</td>
              <td className="text-right tabular-nums text-t2">{bytes(d.avail)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function DeviceRows({ dev, depth }: { dev: BlockDevice; depth: number }) {
  return (
    <Fragment>
      <tr>
        <td>
          <span className="mono flex items-center gap-2 text-t1" style={{ paddingLeft: depth * 18 }}>
            {depth > 0 && <span className="text-t3">└</span>}
            {depth === 0 && <HardDrive className="text-t3" />}
            {dev.name}
          </span>
        </td>
        <td>
          <span className={cn("badge", dev.type === "disk" && "ac")}>{TYPE_LABEL[dev.type] ?? dev.type}</span>
        </td>
        <td className="text-right tabular-nums">{size(dev.size)}</td>
        <td className="text-t2">{dev.fstype ?? <span className="text-t3">—</span>}</td>
        <td className="mono text-t2">{dev.mountpoint ?? <span className="text-t3">—</span>}</td>
        <td className="max-w-[220px] truncate text-t3">{dev.model?.trim() || "—"}</td>
      </tr>
      {dev.children?.map((c) => (
        <DeviceRows key={c.name} dev={c} depth={depth + 1} />
      ))}
    </Fragment>
  );
}

export function DisksTab() {
  const { data, isLoading, error, refetch, isFetching } = useServerQuery(["disks"], systemApi.disks, {
    staleTime: 30_000,
  });
  if (isLoading) return <LoadingRows rows={8} />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (!data) return null;
  const [usage, blk] = data;
  const devices = blk?.blockdevices ?? [];
  return (
    <div className="flex flex-col gap-3 p-6">
      <div className="card !p-0">
        <div className="ch px-5 pt-4 pb-2">
          <h2>Dosya sistemleri</h2>
          <span className="flex items-center gap-2">
            df çıktısı · {usage.length} bağlama
            <IconButton label="Yenile" onClick={() => refetch()}>
              <RefreshCw className={cn(isFetching && "spin")} />
            </IconButton>
          </span>
        </div>
        <UsageTable list={usage} />
      </div>
      <div className="card !p-0">
        <div className="ch px-5 pt-4 pb-2">
          <h2>Blok aygıtları</h2>
          <span>lsblk</span>
        </div>
        {devices.length === 0 ? (
          <EmptyState
            className="!min-h-[120px]"
            title="Blok aygıtı bilgisi yok"
            body="lsblk bulunamadı veya çıktısı okunamadı."
          />
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Aygıt</th>
                <th>Tür</th>
                <th className="text-right">Boyut</th>
                <th>Dosya sistemi</th>
                <th>Bağlama noktası</th>
                <th>Model</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <DeviceRows key={d.name} dev={d} depth={0} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
