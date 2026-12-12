import { useEffect, useRef } from "react";
import { errorMessage } from "@/lib/ipc";
import { monitoringApi } from "@/services/monitoring";
import type { LogSource } from "@/types";

interface Handlers {
  onReset: () => void;
  onLines: (lines: string[]) => void;
  onEnd: (reason: string) => void;
  onError: (message: string) => void;
}

/**
 * Runs a live log stream while `source` is non-null. Stops the backend stream on unmount
 * or whenever the source / server changes. Lines are batched per animation frame.
 */
export function useLogStream(
  serverId: string | null,
  source: LogSource | null,
  lines: number,
  handlers: Handlers,
) {
  const h = useRef(handlers);
  useEffect(() => {
    h.current = handlers;
  });
  const key = source ? JSON.stringify(source) : null;

  useEffect(() => {
    if (!serverId || !key) return;
    const src = JSON.parse(key) as LogSource;
    let cancelled = false;
    let streamId: string | null = null;
    let partial = "";
    let pending: string[] = [];
    let frame = 0;
    const flush = () => {
      frame = 0;
      if (cancelled || pending.length === 0) return;
      const batch = pending;
      pending = [];
      h.current.onLines(batch);
    };
    h.current.onReset();
    monitoringApi
      .stream(serverId, src, lines, (e) => {
        if (cancelled) return;
        if (e.type === "data") {
          const parts = (partial + e.text).split(/\r?\n/);
          partial = parts.pop() ?? "";
          pending.push(...parts);
          if (!frame) frame = requestAnimationFrame(flush);
        } else {
          if (partial) pending.push(partial);
          partial = "";
          flush();
          h.current.onEnd(e.reason);
        }
      })
      .then((id) => {
        if (cancelled) void monitoringApi.stopStream(id).catch(() => undefined);
        else streamId = id;
      })
      .catch((e: unknown) => {
        if (!cancelled) h.current.onError(errorMessage(e));
      });
    return () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      if (streamId) void monitoringApi.stopStream(streamId).catch(() => undefined);
    };
  }, [serverId, key, lines]);
}
