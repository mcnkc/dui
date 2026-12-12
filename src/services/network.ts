import { call } from "@/lib/ipc";
import type { Socket, TunnelConfig, TunnelKind, TunnelStatus, UfwStatus } from "@/types";

export const networkApi = {
  listening: (serverId: string) => call<Socket[]>("net_listening", { serverId }),
  connections: (serverId: string) => call<Socket[]>("net_connections", { serverId }),
  ping: (serverId: string, host: string, count = 4) => call<string>("net_ping", { serverId, host, count }),
  traceroute: (serverId: string, host: string) => call<string>("net_traceroute", { serverId, host }),
  dns: (serverId: string, host: string, record: string) =>
    call<string>("net_dns", { serverId, host, record }),
  ufwStatus: (serverId: string) => call<UfwStatus>("ufw_status", { serverId }),
  ufwSetEnabled: (serverId: string, enabled: boolean) =>
    call<string>("ufw_set_enabled", { serverId, enabled }),
  ufwAdd: (serverId: string, action: string, port: string, proto: string | null, from: string | null) =>
    call<string>("ufw_add", { serverId, action, port, proto, from }),
  ufwDelete: (serverId: string, number: number) => call<string>("ufw_delete", { serverId, number }),
  tunnels: (serverId: string) => call<[TunnelConfig, TunnelStatus][]>("tunnels_list", { serverId }),
  saveTunnel: (tunnel: TunnelConfig) => call<string>("tunnel_save", { tunnel }),
  deleteTunnel: (id: string) => call<void>("tunnel_delete", { id }),
  startTunnel: (id: string) => call<TunnelStatus>("tunnel_start", { id }),
  stopTunnel: (id: string) => call<void>("tunnel_stop", { id }),
  portCheck: (serverId: string, kind: TunnelKind, host: string, port: number) =>
    call<boolean>("port_check", { serverId, kind, host, port }),
};
