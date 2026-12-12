import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useActiveServer } from "@/hooks/useActiveServer";
import { inTauri } from "@/lib/ipc";
import { settingsApi } from "@/services/general";
import { monitoringApi } from "@/services/monitoring";
import { useMetrics } from "@/stores/metrics";
import { useHealthAlerts } from "./HealthAlerts";

/** Samples real metrics for the connected active server. Never fabricates data. */
export function MetricsPoller() {
  const { serverId, connected } = useActiveServer();
  const { data: settings } = useQuery({ queryKey: ["settings"], queryFn: settingsApi.all, enabled: inTauri });
  const interval = Math.max(2, Number(settings?.["monitoring.intervalSec"] ?? 3)) * 1000;
  useEffect(() => {
    if (!serverId || !connected) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const m = await monitoringApi.sample(serverId);
        if (!stop) useMetrics.getState().push(serverId, m);
      } catch {
        /* connection state is reported separately */
      }
      if (!stop) timer = setTimeout(tick, interval);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [serverId, connected, interval]);
  return null;
}

export function useServerMetrics() {
  const { serverId } = useActiveServer();
  const history = useMetrics((s) => (serverId ? s.history[serverId] : undefined)) ?? [];
  return { history, latest: history[history.length - 1] };
}

const NO_DISKS: never[] = [];

/** Background health watcher: toasts when a threshold is newly crossed, on any page. */
export function HealthWatcher() {
  const { serverId } = useActiveServer();
  const { latest } = useServerMetrics();
  useHealthAlerts(serverId, latest, NO_DISKS, true);
  return null;
}
