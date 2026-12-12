import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownUp, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, EmptyState, ErrorState, LoadingRows, TabPanel, Tabs } from "@/components/ui";
import { errorMessage } from "@/lib/ipc";
import { rate } from "@/lib/format";
import { transfersApi } from "@/services/files";
import { toast } from "@/stores/toast";
import { useFiles } from "./filesStore";
import { TransferHistory } from "./TransferHistory";
import { TransferRow } from "./TransferRow";

/** Collapsible transfer queue (live via EventBridge → ["transfers"] cache) + history. */
export function TransferPanel({ serverId }: { serverId: string }) {
  const open = useFiles((s) => s.transfersOpen);
  const setOpen = useFiles((s) => s.setTransfersOpen);
  const [tab, setTab] = useState("queue");
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["transfers"], queryFn: transfersApi.list });
  const jobs = q.data ?? [];
  const active = jobs.filter((j) => j.state === "running" || j.state === "queued");
  const finished = jobs.filter((j) => j.state === "done" || j.state === "error" || j.state === "cancelled");
  const speed = active.reduce((a, j) => a + (j.state === "running" ? j.bytesPerSec : 0), 0);
  const doneUp = jobs.filter(
    (j) => j.direction === "upload" && j.state === "done" && j.serverId === serverId,
  ).length;
  const doneDown = jobs.filter((j) => j.direction === "download" && j.state === "done").length;

  // Completed transfers change directory listings.
  useEffect(() => {
    if (doneUp) void qc.invalidateQueries({ queryKey: [serverId, "files"] });
  }, [doneUp, serverId, qc]);
  useEffect(() => {
    if (doneDown) void qc.invalidateQueries({ queryKey: ["local"] });
  }, [doneDown, qc]);
  useEffect(() => {
    if (finished.length) void qc.invalidateQueries({ queryKey: ["transfer-history"] });
  }, [finished.length, qc]);

  const clear = async () => {
    try {
      await transfersApi.clear();
      await qc.invalidateQueries({ queryKey: ["transfers"] });
    } catch (e) {
      toast.err("Temizlenemedi", errorMessage(e));
    }
  };

  return (
    <div className="flex flex-none flex-col border-t border-ln">
      <button
        type="button"
        className="flex h-9 flex-none items-center gap-2 px-4 text-[12px] text-t3 hover:text-t1"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ArrowDownUp />
        <span className="text-t2">Aktarımlar</span>
        {active.length > 0 ? (
          <span className="badge ac">
            {active.length} etkin · {rate(speed)}
          </span>
        ) : (
          <span>{jobs.length ? `${jobs.length} iş` : "boş"}</span>
        )}
        <span className="ml-auto">{open ? <ChevronDown /> : <ChevronUp />}</span>
      </button>
      {open && (
        <div className="flex h-[240px] flex-col">
          <Tabs
            value={tab}
            onValueChange={setTab}
            tabs={[
              { id: "queue", label: "Kuyruk" },
              { id: "history", label: "Geçmiş" },
            ]}
            right={
              tab === "queue" && (
                <Button icon={<Trash2 />} disabled={!finished.length} onClick={clear}>
                  Bitenleri temizle
                </Button>
              )
            }
          >
            <TabPanel value="queue" className="px-4">
              {q.isLoading && <LoadingRows rows={3} />}
              {q.error && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
              {q.data && jobs.length === 0 && (
                <EmptyState
                  icon={ArrowDownUp}
                  title="Kuyrukta aktarım yok"
                  body="Dosyaları sürükleyip bırakın veya araç çubuğundan yükleyin."
                  className="!min-h-[120px]"
                />
              )}
              {jobs.map((j) => (
                <TransferRow key={j.id} job={j} />
              ))}
            </TabPanel>
            <TabPanel value="history">
              {tab === "history" && <TransferHistory serverId={serverId} />}
            </TabPanel>
          </Tabs>
        </div>
      )}
    </div>
  );
}
