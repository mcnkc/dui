import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Pencil, Plus, SquareCode, Star, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  Button,
  DropdownMenu,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingRows,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { snippetsApi } from "@/services/general";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import type { Snippet } from "@/types";
import { insertActive } from "./actions";
import { SnippetForm, snippetDraft, type SnippetDraft } from "./SnippetForm";

/** Saved commands. Click inserts into the active terminal, double-click runs. */
export function SnippetsPanel({ serverId }: { serverId: string | null }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["snippets", serverId],
    queryFn: () => snippetsApi.list(serverId),
  });
  const [q, setQ] = useState("");
  const [form, setForm] = useState<SnippetDraft | null>(null);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const list = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("tr");
    const all = (data ?? []).filter(
      (s) => !n || `${s.name} ${s.command}`.toLocaleLowerCase("tr").includes(n),
    );
    return all.sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, "tr"));
  }, [data, q]);

  const save = async (d: SnippetDraft) => {
    try {
      await snippetsApi.save({
        id: d.id,
        name: d.name,
        command: d.command,
        serverId: d.scoped ? serverId : null,
        favorite: d.favorite,
      });
      await qc.invalidateQueries({ queryKey: ["snippets"] });
      setForm(null);
      toast.ok("Parçacık kaydedildi");
    } catch (e) {
      toast.err("Parçacık kaydedilemedi", errorMessage(e));
    }
  };

  const toggleFav = async (s: Snippet) => {
    try {
      await snippetsApi.save({ ...s, favorite: !s.favorite });
      await qc.invalidateQueries({ queryKey: ["snippets"] });
    } catch (e) {
      toast.err("Güncellenemedi", errorMessage(e));
    }
  };

  const remove = async (s: Snippet) => {
    if (!(await confirm({ title: "Parçacık silinsin mi?", body: s.name, danger: true, confirmLabel: "Sil" })))
      return;
    try {
      await snippetsApi.remove(s.id);
      await qc.invalidateQueries({ queryKey: ["snippets"] });
    } catch (e) {
      toast.err("Silinemedi", errorMessage(e));
    }
  };

  const onClick = (s: Snippet) => {
    clearTimeout(clickTimer.current);
    clickTimer.current = setTimeout(() => {
      if (!insertActive(s.command)) toast.info("Açık terminal yok");
    }, 220);
  };
  const onDouble = (s: Snippet) => {
    clearTimeout(clickTimer.current);
    if (!insertActive(s.command, true)) toast.info("Açık terminal yok");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 p-3">
        <Input
          className="h-7"
          placeholder="Parçacık ara"
          aria-label="Parçacık ara"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <IconButton label="Yeni parçacık" onClick={() => setForm(snippetDraft())}>
          <Plus />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 pb-3">
        {isLoading && <LoadingRows rows={4} />}
        {error && <ErrorState error={error} onRetry={() => void refetch()} />}
        {data && list.length === 0 && (
          <EmptyState
            icon={SquareCode}
            title={data.length ? "Eşleşen parçacık yok" : "Parçacık yok"}
            body={
              data.length ? undefined : "Sık kullandığınız komutları kaydedin; tek tıkla terminale ekleyin."
            }
            action={
              !data.length && (
                <Button icon={<Plus />} onClick={() => setForm(snippetDraft())}>
                  Parçacık ekle
                </Button>
              )
            }
          />
        )}
        {list.map((s) => (
          <div key={s.id} className="group -mx-2 flex items-start gap-1 rounded-lg px-2 py-1.5 hover:bg-s3">
            <IconButton
              label={s.favorite ? "Favorilerden çıkar" : "Favorilere ekle"}
              className={cn("size-6", s.favorite && "text-ac")}
              onClick={() => void toggleFav(s)}
            >
              <Star className={cn(s.favorite && "fill-current")} />
            </IconButton>
            <button
              className="min-w-0 flex-1 text-left"
              title="Tıkla: ekle · Çift tıkla: çalıştır"
              onClick={() => onClick(s)}
              onDoubleClick={() => onDouble(s)}
            >
              <div className="truncate text-t1">{s.name}</div>
              <div className="mono truncate text-[11px] text-t3">{s.command}</div>
            </button>
            <DropdownMenu
              trigger={
                <IconButton
                  label="Parçacık işlemleri"
                  className="size-6 opacity-0 group-hover:opacity-100 data-[state=open]:opacity-100"
                >
                  <MoreHorizontal />
                </IconButton>
              }
              items={[
                { label: "Düzenle", icon: <Pencil />, onSelect: () => setForm(snippetDraft(s)) },
                { label: "Sil", icon: <Trash2 />, danger: true, onSelect: () => void remove(s) },
              ]}
            />
          </div>
        ))}
      </div>
      <div className="border-t border-ln px-3 py-2 text-[11px] text-t3">
        Tıkla: terminale ekle · Çift tıkla: çalıştır
      </div>
      {form && <SnippetForm initial={form} onClose={() => setForm(null)} onSave={save} />}
    </div>
  );
}
