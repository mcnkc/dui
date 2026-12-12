import * as M from "@radix-ui/react-dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronUp, Hand, ShieldCheck, ShieldQuestion, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { errorMessage } from "@/lib/ipc";
import { serversApi } from "@/services/servers";
import { toast } from "@/stores/toast";
import type { AiMode } from "@/types";

export const MODES: { id: AiMode; label: string; body: string; icon: ReactNode }[] = [
  {
    id: "ask",
    label: "Onay ister",
    body: "İncelemeler otomatik; her değişiklik onayınızı bekler.",
    icon: <ShieldQuestion />,
  },
  {
    id: "smart",
    label: "Akıllı onay",
    body: "Okuma ve düşük riskli işlemler otomatik; diğerleri onay ister.",
    icon: <ShieldCheck />,
  },
  {
    id: "auto",
    label: "Güven skoruyla otomatik",
    body: "Bağımsız incelemeden geçen adımlar otomatik çalışır; şüpheli olanlar onaya düşer. Kritik işlemler her zaman sorulur.",
    icon: <Zap />,
  },
  {
    id: "manual",
    label: "Tamamen manuel",
    body: "AI yalnızca plan yapar; her adımı siz başlatırsınız.",
    icon: <Hand />,
  },
];

/** Drop-up in the composer to switch the server's AI permission mode. */
export function ModeMenu({
  serverId,
  mode,
  disabled,
}: {
  serverId: string;
  mode: AiMode;
  disabled?: boolean;
}) {
  const qc = useQueryClient();
  const cur = MODES.find((m) => m.id === mode) ?? MODES[0];
  const choose = async (m: AiMode) => {
    if (m === mode) return;
    try {
      await serversApi.setAiMode(serverId, m);
      await qc.invalidateQueries({ queryKey: ["servers"] });
    } catch (e) {
      toast.err("İzin kipi değiştirilemedi", errorMessage(e));
    }
  };
  return (
    <M.Root modal={false}>
      <M.Trigger asChild disabled={disabled}>
        <button
          type="button"
          className="flex h-6 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-[11px] text-t3 hover:bg-s3 hover:text-t1 disabled:opacity-50 [&_svg]:!size-3.5"
          title="DUI AI izin kipi (bu sunucu için)"
        >
          {cur.icon}
          <span className="truncate">{cur.label}</span>
          <ChevronUp className="!size-3 flex-none" />
        </button>
      </M.Trigger>
      <M.Portal>
        <M.Content className="menu !w-[300px]" side="top" align="start" sideOffset={6}>
          {MODES.map((m) => (
            <M.Item
              key={m.id}
              className="menu-item !h-auto !items-start !py-2"
              onSelect={() => void choose(m.id)}
            >
              <span className="mt-0.5">{m.icon}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-t1">{m.label}</span>
                <span className="whitespace-normal text-[11px] leading-4 text-t3">{m.body}</span>
              </span>
              {m.id === mode && <Check className="mt-0.5 text-ac" />}
            </M.Item>
          ))}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}
