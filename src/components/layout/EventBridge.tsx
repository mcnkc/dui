import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { FILE_TOOLS, runUiAction } from "@/components/ai-panel/appContext";
import { useTauriEvent } from "@/hooks/useTauriEvent";
import { inTauri } from "@/lib/ipc";
import { serversApi } from "@/services/servers";
import { useAi } from "@/stores/ai";
import { useServers } from "@/stores/servers";
import { toast } from "@/stores/toast";
import type { AiEvent, ConnStatus, TransferJob } from "@/types";

/** Routes backend events into stores and the query cache. Mounted once. */
export function EventBridge() {
  const qc = useQueryClient();
  const setStatus = useServers((s) => s.setStatus);

  useEffect(() => {
    if (!inTauri) return;
    serversApi
      .statuses()
      .then(useServers.getState().setStatuses)
      .catch(() => undefined);
  }, []);

  useTauriEvent<ConnStatus>("connection-status", (s) => {
    const prev = useServers.getState().statuses[s.serverId];
    setStatus(s);
    if (
      prev?.state === "connected" &&
      (s.state === "reconnecting" || s.state === "disconnected") &&
      s.message
    ) {
      toast.warn("Bağlantı kesildi", s.message);
    }
    if (prev?.state === "reconnecting" && s.state === "connected") toast.ok("Yeniden bağlandı");
    if (s.state === "connected" || s.state === "disconnected")
      qc.invalidateQueries({ queryKey: [s.serverId] });
  });

  useTauriEvent<AiEvent>("ai-event", (e) => {
    useAi.getState().apply(e);
    if (e.type === "uiAction") runUiAction(e, qc);
    // Files the assistant created or changed show up without a manual refresh.
    if (
      e.type === "step" &&
      e.step.status === "done" &&
      (FILE_TOOLS.has(e.step.tool) || e.step.tool === "execute_command")
    ) {
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[1] === "files" });
    }
    if (e.type === "turnFinished") qc.invalidateQueries({ queryKey: ["ai-conversations"] });
  });

  useTauriEvent<TransferJob>("transfer-event", (job) => {
    qc.setQueryData<TransferJob[]>(["transfers"], (old) => {
      const list = old ?? [];
      const i = list.findIndex((j) => j.id === job.id);
      if (i === -1) return [job, ...list];
      const next = list.slice();
      next[i] = job;
      return next;
    });
    if (job.state === "error") toast.err("Aktarım başarısız", `${job.remotePath}\n${job.error ?? ""}`);
  });

  useTauriEvent("activity-event", () => qc.invalidateQueries({ queryKey: ["activity"] }));
  useTauriEvent("tunnel-event", () =>
    qc.invalidateQueries({ predicate: (q) => q.queryKey.includes("tunnels") }),
  );

  return null;
}
