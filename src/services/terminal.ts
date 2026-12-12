import { Channel } from "@tauri-apps/api/core";
import { call } from "@/lib/ipc";
import type { TermEvent } from "@/types";

export const terminalApi = {
  open: (serverId: string, cols: number, rows: number, onEvent: (e: TermEvent) => void) => {
    const channel = new Channel<TermEvent>();
    channel.onmessage = onEvent;
    return call<string>("terminal_open", { serverId, cols, rows, onEvent: channel });
  },
  write: (id: string, data: string) => call<void>("terminal_write", { id, data }),
  resize: (id: string, cols: number, rows: number) => call<void>("terminal_resize", { id, cols, rows }),
  close: (id: string) => call<void>("terminal_close", { id }),
};
