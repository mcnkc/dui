import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, Dialog, ErrorState, LoadingRows, Textarea } from "@/components/ui";
import { errorMessage } from "@/lib/ipc";
import { aiApi } from "@/services/ai";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";

const MAX_BYTES = 4096;

/** View, edit and clear the per-server notes DUI AI keeps across conversations. */
export function NotesDialog({
  serverId,
  serverName,
  open,
  onOpenChange,
}: {
  serverId: string;
  serverName: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const key = ["ai-notes", serverId];
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: key,
    queryFn: () => aiApi.notes(serverId),
    enabled: open,
    staleTime: 0,
  });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data !== undefined) setText(data);
  }, [data]);

  const bytes = new TextEncoder().encode(text).length;
  const save = async (content: string) => {
    setBusy(true);
    try {
      const stored = await aiApi.setNotes(serverId, content);
      qc.setQueryData(key, stored);
      setText(stored);
      toast.ok(content ? "Notlar kaydedildi" : "Notlar temizlendi", serverName);
    } catch (e) {
      toast.err("Notlar kaydedilemedi", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`AI notları · ${serverName}`}
      description="DUI AI'nın bu sunucu hakkında sohbetler arasında hatırladığı bilgiler. Her istekte modele veri olarak gönderilir; kuralları değiştiremez. Parola ve anahtar gibi gizli bilgiler kaydedilmez."
      width={560}
      footer={
        <>
          <Button
            variant="danger"
            disabled={busy || !data}
            onClick={async () => {
              const ok = await confirm({
                title: "Notlar temizlensin mi?",
                body: `DUI AI, ${serverName} hakkında kaydettiği tüm notları unutacak.`,
                confirmLabel: "Temizle",
                danger: true,
              });
              if (ok) await save("");
            }}
          >
            Temizle
          </Button>
          <span className="flex-1" />
          <Button onClick={() => onOpenChange(false)}>Kapat</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={text === (data ?? "") || bytes > MAX_BYTES}
            onClick={() => void save(text)}
          >
            Kaydet
          </Button>
        </>
      }
    >
      {isLoading ? (
        <LoadingRows />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <Textarea
            className="mono min-h-[220px] w-full"
            value={text}
            placeholder="Henüz not yok. DUI AI kalıcı bir bilgi öğrendiğinde buraya ekler; siz de yazabilirsiniz."
            onChange={(e) => setText(e.target.value)}
          />
          <div className={bytes > MAX_BYTES ? "mt-1 text-[12px] text-err" : "mt-1 text-[12px] text-t3"}>
            {bytes} / {MAX_BYTES} bayt
          </div>
        </>
      )}
    </Dialog>
  );
}
