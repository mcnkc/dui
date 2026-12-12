import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { inTauri } from "@/lib/ipc";
import { settingsApi } from "@/services/general";

export function useSettings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["settings"], queryFn: settingsApi.all, enabled: inTauri });
  const m = useMutation({
    mutationFn: ({ key, value }: { key: string; value: unknown }) => settingsApi.set(key, value),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }),
  });
  const get = <T,>(key: string, def: T): T => (q.data?.[key] as T | undefined) ?? def;
  return { settings: q.data, get, set: (key: string, value: unknown) => m.mutate({ key, value }) };
}
