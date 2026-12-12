import { useQuery } from "@tanstack/react-query";
import { serversApi } from "@/services/servers";
import { useServers } from "@/stores/servers";
import type { ServerProfile } from "@/types";

export function useServerList() {
  return useQuery({ queryKey: ["servers"], queryFn: serversApi.list, staleTime: 30_000 });
}

/** Active server profile + live connection state. */
export function useActiveServer() {
  const { data: servers = [], isLoading } = useServerList();
  const activeId = useServers((s) => s.activeId);
  const status = useServers((s) => (activeId ? s.statuses[activeId] : undefined));
  const server: ServerProfile | undefined = servers.find((s) => s.id === activeId) ?? undefined;
  return {
    server,
    servers,
    isLoading,
    status,
    connected: status?.state === "connected",
    serverId: server?.id ?? null,
  };
}
