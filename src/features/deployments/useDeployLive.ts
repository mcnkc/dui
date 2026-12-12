import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useTauriEvent } from "@/hooks/useTauriEvent";
import type { DeployEvent } from "@/types";

export interface LiveStep {
  name: string;
  status: string;
}

export interface LiveRun {
  runId: string;
  deploymentId: string;
  steps: LiveStep[];
  log: string;
  status: string;
}

const MAX_LOG = 400_000;

/**
 * Tracks the most recent run per deployment from `deploy-event`. A run is adopted on its
 * "started" event; later events are applied only when their runId matches.
 */
export function useDeployLive() {
  const qc = useQueryClient();
  const [runs, setRuns] = useState<Record<string, LiveRun>>({});

  const onEvent = useCallback(
    (e: DeployEvent) => {
      setRuns((all) => {
        const cur = all[e.deploymentId];
        if (e.type === "started") {
          return {
            ...all,
            [e.deploymentId]: {
              runId: e.runId,
              deploymentId: e.deploymentId,
              steps: [],
              log: "",
              status: "running",
            },
          };
        }
        if (!cur || cur.runId !== e.runId) return all;
        let next: LiveRun = cur;
        switch (e.type) {
          case "log": {
            const log = cur.log + e.text;
            next = { ...cur, log: log.length > MAX_LOG ? log.slice(-MAX_LOG) : log };
            break;
          }
          case "step": {
            const i = cur.steps.findIndex((s) => s.name === e.step);
            const steps =
              i === -1
                ? [...cur.steps, { name: e.step, status: e.status }]
                : cur.steps.map((s, j) => (j === i ? { ...s, status: e.status } : s));
            next = { ...cur, steps };
            break;
          }
          case "finished":
            next = {
              ...cur,
              status: e.status,
              steps: cur.steps.map((s) =>
                s.status === "running" ? { ...s, status: e.status === "success" ? "done" : "error" } : s,
              ),
            };
            break;
        }
        return { ...all, [e.deploymentId]: next };
      });
      if (e.type === "started" || e.type === "finished")
        qc.invalidateQueries({ queryKey: ["deploy-runs", e.deploymentId] });
      // Release list is server-scoped: key is [serverId, "deploy-releases", deploymentId].
      if (e.type === "finished")
        qc.invalidateQueries({
          predicate: (q) => q.queryKey[1] === "deploy-releases" && q.queryKey[2] === e.deploymentId,
        });
    },
    [qc],
  );

  useTauriEvent<DeployEvent>("deploy-event", onEvent);

  /** Adopt a run id returned by `deployApi.run` in case the "started" event was missed. */
  const adopt = useCallback((deploymentId: string, runId: string) => {
    setRuns((all) =>
      all[deploymentId]?.runId === runId
        ? all
        : { ...all, [deploymentId]: { runId, deploymentId, steps: [], log: "", status: "running" } },
    );
  }, []);

  return { runs, adopt };
}
