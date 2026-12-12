import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AppError, errorMessage } from "@/lib/ipc";
import { serversApi } from "@/services/servers";
import { toast } from "@/stores/toast";
import { useServers } from "@/stores/servers";
import { useHostKey } from "./hostKey";

/**
 * Connect with interactive host key verification. Returns true when connected.
 */
export async function connectWithVerification(serverId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const st = await serversApi.connect(serverId);
      useServers.getState().setStatus(st);
      return true;
    } catch (e) {
      if (e instanceof AppError && (e.kind === "hostKeyUnknown" || e.kind === "hostKeyMismatch") && e.data) {
        const trusted = await useHostKey.getState().ask(e.data, e.kind === "hostKeyMismatch");
        if (!trusted) {
          toast.warn("Bağlantı iptal edildi", "Ana makine anahtarı onaylanmadı.");
          return false;
        }
        await serversApi.trustHostKey(e.data);
        continue;
      }
      toast.err("Bağlanılamadı", errorMessage(e));
      return false;
    }
  }
  return false;
}

export function useConnect() {
  const qc = useQueryClient();
  return useCallback(
    async (serverId: string) => {
      const ok = await connectWithVerification(serverId);
      if (ok) qc.invalidateQueries({ queryKey: ["servers"] });
      return ok;
    },
    [qc],
  );
}
