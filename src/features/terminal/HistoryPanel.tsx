import { CornerDownLeft, History, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, IconButton, Input } from "@/components/ui";
import { confirm } from "@/stores/confirm";
import { insertActive } from "./actions";
import { useTermHistory } from "./historyStore";

const EMPTY: string[] = [];

/** Lines submitted in terminals of this server (best-effort capture). Click re-sends. */
export function HistoryPanel({ serverId }: { serverId: string | null }) {
  const lines = useTermHistory((s) => (serverId ? (s.byServer[serverId] ?? EMPTY) : EMPTY));
  const { remove, clear } = useTermHistory();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("tr");
    return n ? lines.filter((l) => l.toLocaleLowerCase("tr").includes(n)) : lines;
  }, [lines, q]);

  if (!serverId)
    return (
      <EmptyState
        icon={History}
        title="Terminal yok"
        body="Geçmiş, açık terminalin sunucusuna göre gösterilir."
      />
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 p-3">
        <Input
          className="h-7"
          placeholder="Geçmişte ara"
          aria-label="Geçmişte ara"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <IconButton
          label="Geçmişi temizle"
          disabled={!lines.length}
          onClick={async () => {
            if (
              await confirm({
                title: "Komut geçmişi temizlensin mi?",
                body: "Bu sunucu için kaydedilen tüm satırlar silinir.",
                danger: true,
              })
            )
              clear(serverId);
          }}
        >
          <Trash2 />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 pb-3">
        {shown.length === 0 && (
          <div className="px-1 py-6 text-center text-[12px] text-t3">
            {lines.length ? "Eşleşen komut yok" : "Henüz komut gönderilmedi"}
          </div>
        )}
        {shown.map((l) => (
          <div key={l} className="row group h-8 gap-1">
            <button
              className="mono min-w-0 flex-1 truncate text-[12px] text-t2 hover:text-t1"
              title={`Yeniden çalıştır: ${l}`}
              onClick={() => insertActive(l, true)}
            >
              {l}
            </button>
            <IconButton
              label="Terminale ekle"
              className="size-6 opacity-0 group-hover:opacity-100"
              onClick={() => insertActive(l)}
            >
              <CornerDownLeft />
            </IconButton>
            <IconButton
              label="Geçmişten kaldır"
              className="size-6 opacity-0 group-hover:opacity-100"
              onClick={() => remove(serverId, l)}
            >
              <X />
            </IconButton>
          </div>
        ))}
      </div>
      <div className="border-t border-ln px-3 py-2 text-[11px] text-t3">
        Tıkla: yeniden çalıştır · Tahmini kayıt; sekme tamamlama izlenmez.
      </div>
    </div>
  );
}
