import type { ReactNode } from "react";
import { HardDriveDownload, MoreHorizontal, Power, PowerOff, RefreshCcw, Save } from "lucide-react";
import { Button, DropdownMenu } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { errorMessage } from "@/lib/ipc";
import { pm2Api } from "@/services/pm2";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import type { CommandOutput } from "./OutputDialog";
import { useInvalidatePm2 } from "./usePm2";

type Op = "save" | "resurrect" | "startup" | "unstartup" | "update";

const OPS: Record<Op, { label: string; title: string; body: string; danger?: boolean }> = {
  save: {
    label: "Süreç listesini kaydet",
    title: "pm2 save çalıştırılsın mı?",
    body: "Çalışan süreç listesi kaydedilir; yeniden başlatmada bu liste geri yüklenir.",
  },
  resurrect: {
    label: "Kayıtlı listeyi geri yükle",
    title: "pm2 resurrect çalıştırılsın mı?",
    body: "Son kaydedilen süreç listesi yeniden başlatılır.",
  },
  startup: {
    label: "Açılışta başlat (startup)",
    title: "PM2 açılış servisi kurulsun mu?",
    body: "systemd açılış betiği yönetici yetkisiyle (sudo) kurulur.",
  },
  unstartup: {
    label: "Açılış servisini kaldır",
    title: "PM2 açılış servisi kaldırılsın mı?",
    body: "Sunucu yeniden başladığında PM2 süreçleri otomatik başlamaz.",
    danger: true,
  },
  update: {
    label: "PM2 daemon'ını güncelle",
    title: "pm2 update çalıştırılsın mı?",
    body: "PM2 daemon'ı yeniden başlatılır; süreçler kısa süre yeniden yüklenir.",
    danger: true,
  },
};

export function GlobalMenu({ onOutput }: { onOutput: (o: CommandOutput) => void }) {
  const { serverId } = useActiveServer();
  const invalidate = useInvalidatePm2();
  const run = async (op: Op) => {
    if (!serverId) return;
    const o = OPS[op];
    if (!(await confirm({ title: o.title, body: o.body, danger: o.danger, confirmLabel: "Çalıştır" })))
      return;
    try {
      const out = await pm2Api.global(serverId, op);
      onOutput({ title: `pm2 ${op}`, text: out });
    } catch (e) {
      toast.err(`pm2 ${op} başarısız`, errorMessage(e));
    } finally {
      void invalidate();
    }
  };
  const icon: Record<Op, ReactNode> = {
    save: <Save />,
    resurrect: <HardDriveDownload />,
    startup: <Power />,
    unstartup: <PowerOff />,
    update: <RefreshCcw />,
  };
  return (
    <DropdownMenu
      trigger={
        <Button icon={<MoreHorizontal />} aria-label="PM2 genel işlemleri">
          PM2
        </Button>
      }
      items={(Object.keys(OPS) as Op[]).flatMap((op) => [
        ...(op === "startup" ? [{ label: "", separator: true }] : []),
        { label: OPS[op].label, icon: icon[op], danger: OPS[op].danger, onSelect: () => void run(op) },
      ])}
    />
  );
}
