import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { useActiveServer } from "./useActiveServer";

/**
 * Query scoped to the active, connected server. The server id is part of the key so
 * data from different servers never mixes.
 */
export function useServerQuery<T>(
  key: readonly unknown[],
  fn: (serverId: string) => Promise<T>,
  opts?: Omit<UseQueryOptions<T, Error, T, readonly unknown[]>, "queryKey" | "queryFn" | "enabled"> & {
    enabled?: boolean;
  },
) {
  const { serverId, connected } = useActiveServer();
  return useQuery({
    queryKey: [serverId, ...key] as const,
    queryFn: () => fn(serverId as string),
    enabled: !!serverId && connected && (opts?.enabled ?? true),
    ...opts,
  });
}
