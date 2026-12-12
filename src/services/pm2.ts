import { call } from "@/lib/ipc";
import type { NewPm2App, Pm2Status } from "@/types";

export const pm2Api = {
  status: (serverId: string) => call<Pm2Status>("pm2_status", { serverId }),
  action: (serverId: string, name: string, action: string) =>
    call<string>("pm2_action", { serverId, name, action }),
  scale: (serverId: string, name: string, instances: number) =>
    call<string>("pm2_scale", { serverId, name, instances }),
  logs: (serverId: string, name: string, lines: number, kind: "all" | "out" | "err") =>
    call<string>("pm2_logs", { serverId, name, lines, kind }),
  env: (serverId: string, pmId: number) => call<Record<string, string>>("pm2_env", { serverId, pmId }),
  create: (serverId: string, app: NewPm2App) => call<string>("pm2_create", { serverId, app }),
  startEcosystem: (serverId: string, path: string) => call<string>("pm2_start_ecosystem", { serverId, path }),
  global: (serverId: string, op: "save" | "resurrect" | "startup" | "unstartup" | "update") =>
    call<string>("pm2_global", { serverId, op }),
};
