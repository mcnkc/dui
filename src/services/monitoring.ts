import { Channel } from "@tauri-apps/api/core";
import { call } from "@/lib/ipc";
import type { LogSource, Metrics, ProcessInfo, StreamEvent } from "@/types";

export const monitoringApi = {
  sample: (serverId: string) => call<Metrics>("metrics_sample", { serverId }),
  processes: (serverId: string, limit = 200) => call<ProcessInfo[]>("processes_list", { serverId, limit }),
  kill: (serverId: string, pid: number, signal: string, sudo: boolean) =>
    call<void>("process_kill", { serverId, pid, signal, sudo }),
  logs: (serverId: string, source: LogSource, lines: number, grep?: string) =>
    call<string>("logs_query", { serverId, source, lines, grep: grep ?? null }),
  stream: (serverId: string, source: LogSource, lines: number, onEvent: (e: StreamEvent) => void) => {
    const channel = new Channel<StreamEvent>();
    channel.onmessage = onEvent;
    return call<string>("logs_stream_start", { serverId, source, lines, onEvent: channel });
  },
  stopStream: (id: string) => call<void>("logs_stream_stop", { id }),
};
