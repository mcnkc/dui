import { ArrowDown, ArrowUp, Pause, Play, X } from "lucide-react";
import { IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { bytes, rate } from "@/lib/format";
import { transfersApi } from "@/services/files";
import { toast } from "@/stores/toast";
import type { JobState, TransferJob } from "@/types";
import { baseNameRemote } from "./fileUtils";

export const STATE_LABEL: Record<JobState, string> = {
  queued: "Sırada",
  running: "Aktarılıyor",
  paused: "Duraklatıldı",
  done: "Tamamlandı",
  error: "Hata",
  cancelled: "İptal edildi",
};
const STATE_TONE: Partial<Record<JobState, string>> = {
  done: "ok",
  error: "err",
  paused: "warn",
  running: "ac",
};

const act = async (fn: () => Promise<void>, title: string) => {
  try {
    await fn();
  } catch (e) {
    toast.err(title, errorMessage(e));
  }
};

export function TransferRow({ job }: { job: TransferJob }) {
  const pct =
    job.total > 0 ? Math.min(100, (job.transferred / job.total) * 100) : job.state === "done" ? 100 : 0;
  const up = job.direction === "upload";
  const live = job.state === "running" || job.state === "queued" || job.state === "paused";
  return (
    <div className="row h-auto items-center py-1.5">
      {up ? (
        <ArrowUp className="text-t3" aria-label="Yükleme" />
      ) : (
        <ArrowDown className="text-t3" aria-label="İndirme" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate">{baseNameRemote(job.remotePath)}</span>
          <span className={cn("badge", STATE_TONE[job.state])}>{STATE_LABEL[job.state]}</span>
        </div>
        <div
          className="mono truncate text-[11px] text-t3"
          title={job.error ?? `${job.localPath} ${up ? "→" : "←"} ${job.remotePath}`}
        >
          {job.error ??
            (up ? `${job.localPath} → ${job.remotePath}` : `${job.remotePath} → ${job.localPath}`)}
        </div>
        {live && (
          <div
            className="progress mt-1"
            role="progressbar"
            aria-valuenow={Math.round(pct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
      <div className="mono w-[150px] flex-none text-right text-[11px] text-t3">
        <div>
          {bytes(job.transferred)} / {bytes(job.total)}
        </div>
        {job.state === "running" && <div>{rate(job.bytesPerSec)}</div>}
      </div>
      <div className="flex w-[60px] flex-none justify-end">
        {job.state === "running" && (
          <IconButton
            label="Duraklat"
            onClick={() => void act(() => transfersApi.pause(job.id), "Duraklatılamadı")}
          >
            <Pause />
          </IconButton>
        )}
        {(job.state === "paused" || job.state === "error") && (
          <IconButton
            label="Sürdür"
            onClick={() => void act(() => transfersApi.resume(job.id), "Sürdürülemedi")}
          >
            <Play />
          </IconButton>
        )}
        {live && (
          <IconButton
            label="İptal et"
            onClick={() => void act(() => transfersApi.cancel(job.id), "İptal edilemedi")}
          >
            <X />
          </IconButton>
        )}
      </div>
    </div>
  );
}
