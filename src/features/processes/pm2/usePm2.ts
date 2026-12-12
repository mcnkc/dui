import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useServerQuery } from "@/hooks/useServerQuery";
import { errorMessage } from "@/lib/ipc";
import { pm2Api } from "@/services/pm2";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import type { Pm2App } from "@/types";

export type Pm2Action = "start" | "stop" | "restart" | "reload" | "delete" | "flush";

export const ACTION_LABEL: Record<Pm2Action, string> = {
  start: "Başlat",
  stop: "Durdur",
  restart: "Yeniden başlat",
  reload: "Yeniden yükle",
  delete: "Sil",
  flush: "Günlükleri temizle",
};

const CONFIRM: Partial<Record<Pm2Action, (n: string) => { title: string; body: string }>> = {
  stop: (n) => ({ title: `${n} durdurulsun mu?`, body: "Uygulama yeniden başlatılana kadar hizmet vermez." }),
  delete: (n) => ({
    title: `${n} PM2'den silinsin mi?`,
    body: "Süreç durdurulur ve PM2 listesinden kaldırılır. Uygulama dosyaları silinmez.",
  }),
  flush: (n) => ({
    title: `${n} günlükleri temizlensin mi?`,
    body: "out ve err günlük dosyalarının içeriği kalıcı olarak boşaltılır.",
  }),
};

export function usePm2Status(paused = false) {
  return useServerQuery(["pm2", "status"], pm2Api.status, { refetchInterval: paused ? false : 5000 });
}

export function useInvalidatePm2() {
  const qc = useQueryClient();
  const { serverId } = useActiveServer();
  return useCallback(() => qc.invalidateQueries({ queryKey: [serverId, "pm2"] }), [qc, serverId]);
}

/** Run a PM2 action on an app, confirming destructive ones. Returns true when it ran. */
export function usePm2Action() {
  const { serverId } = useActiveServer();
  const invalidate = useInvalidatePm2();
  return useCallback(
    async (app: Pm2App, action: Pm2Action) => {
      if (!serverId) return false;
      const c = CONFIRM[action]?.(app.name);
      if (c && !(await confirm({ ...c, danger: true, confirmLabel: ACTION_LABEL[action] }))) return false;
      try {
        await pm2Api.action(serverId, app.name, action);
        toast.ok(`${app.name}: ${ACTION_LABEL[action].toLocaleLowerCase("tr")} tamamlandı`);
        return true;
      } catch (e) {
        toast.err(`${app.name}: işlem başarısız`, errorMessage(e));
        return false;
      } finally {
        void invalidate();
      }
    },
    [serverId, invalidate],
  );
}

export function statusTone(status: string): { dot: string; badge: string; label: string } {
  switch (status) {
    case "online":
      return { dot: "", badge: "ok", label: "çalışıyor" };
    case "stopped":
      return { dot: "off", badge: "", label: "durduruldu" };
    case "errored":
      return { dot: "err", badge: "err", label: "hata" };
    case "launching":
    case "stopping":
    case "waiting restart":
    case "one-launch-status":
      return { dot: "warn", badge: "warn", label: status === "stopping" ? "durduruluyor" : "başlatılıyor" };
    default:
      return { dot: "off", badge: "", label: status };
  }
}
