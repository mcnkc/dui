import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  CheckCheck,
  History,
  KeyRound,
  NotebookPen,
  Paperclip,
  PanelRightClose,
  Plus,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Spinner } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { errorMessage, inTauri } from "@/lib/ipc";
import { aiApi } from "@/services/ai";
import { useAi } from "@/stores/ai";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import { buildUiContext } from "./appContext";
import { asksToApproveAll, openAttachmentSource } from "./attachments";
import { ModeMenu } from "./ModeMenu";
import { NotesDialog } from "./NotesDialog";
import { Transcript } from "./Transcript";
import { UsageRing } from "./UsageRing";

export function AiPanel() {
  const open = useUi((s) => s.aiOpen);
  const setOpen = useUi((s) => s.setAiOpen);
  const go = useUi((s) => s.go);
  const { server, connected } = useActiveServer();
  const { conversationId, items, running, thinking, error, attachments, draft, usage } = useAi();
  const { setConversation, addUser, setAttachment, removeAttachment, setDraft, setRunning } =
    useAi.getState();
  // "Approve all" chip: suggested from the message text, removable; only Auto mode honours it.
  const [approveAllOff, setApproveAllOff] = useState(false);
  const autoMode = server?.aiMode === "auto";
  const wantsAll = asksToApproveAll(draft);
  const approveAll = autoMode && wantsAll && !approveAllOff;
  const [histOpen, setHistOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const msgsRef = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();

  const { data: status } = useQuery({
    queryKey: ["ai-status"],
    queryFn: aiApi.status,
    enabled: inTauri && open,
  });
  const { data: convs = [] } = useQuery({
    queryKey: ["ai-conversations"],
    queryFn: aiApi.conversations,
    enabled: inTauri && histOpen,
  });

  useEffect(() => {
    msgsRef.current?.scrollTo({ top: msgsRef.current.scrollHeight, behavior: "smooth" });
  }, [items, thinking]);

  useEffect(() => {
    if (!histOpen) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".hist, [data-hist-toggle]")) setHistOpen(false);
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [histOpen]);

  const send = async () => {
    const text = draft.trim();
    if (!text || !server || running) return;
    // A new chat gets its id now, so only its own events reach this view.
    const id = conversationId ?? crypto.randomUUID();
    if (!conversationId) useAi.setState({ conversationId: id });
    const refs = attachments.map(({ label, source }) => ({ label, source }));
    const ctx = attachments.length
      ? attachments.map((a) => `${a.label}\n\n${a.content}`).join("\n\n---\n\n")
      : null;
    const all = approveAll;
    setDraft("");
    setApproveAllOff(false);
    addUser(text, refs, all);
    setAttachment(null);
    setRunning(true);
    try {
      await aiApi.send(id, server.id, text, ctx, {
        attachments: refs,
        approveAll: all,
        uiContext: buildUiContext(server.id),
      });
    } catch (e) {
      setRunning(false);
      useAi.setState({ error: errorMessage(e) });
    }
  };

  const loadConversation = async (id: string) => {
    setHistOpen(false);
    try {
      const [t, isRunning, u] = await Promise.all([
        aiApi.transcript(id),
        aiApi.running(id),
        aiApi.usage(id).catch(() => null),
      ]);
      setConversation(id, t);
      setRunning(isRunning);
      useAi.getState().setUsage(u);
    } catch (e) {
      toast.err("Sohbet açılamadı", errorMessage(e));
    }
  };

  const configured = status?.configured ?? true;
  const disabled = !server || !configured;

  return (
    <aside className={cn("ai", open && "o")} aria-label="DUI AI" aria-hidden={!open}>
      <div className="aii">
        <div className="ah">
          <b>
            <Sparkles />
            DUI AI
          </b>
          <span className="flex-1" />
          <button
            className="ib"
            title="Sohbet geçmişi"
            aria-label="Geçmiş"
            data-hist-toggle
            onClick={() => setHistOpen((v) => !v)}
          >
            <History />
          </button>
          <button
            className="ib"
            title="Sunucu notları (AI hafızası)"
            aria-label="Sunucu notları"
            disabled={!server}
            onClick={() => setNotesOpen(true)}
          >
            <NotebookPen />
          </button>
          <button
            className="ib"
            title="Yeni sohbet"
            aria-label="Yeni sohbet"
            onClick={() => setConversation(null, [])}
          >
            <Plus />
          </button>
          <button className="ib" title="Kapat" aria-label="Kapat" onClick={() => setOpen(false)}>
            <PanelRightClose />
          </button>
        </div>
        {server && (
          <NotesDialog
            serverId={server.id}
            serverName={server.name}
            open={notesOpen}
            onOpenChange={setNotesOpen}
          />
        )}
        {histOpen && (
          <div className="hist">
            {convs.length === 0 && <div className="p-2 text-t3">Henüz sohbet yok</div>}
            {convs.map((c) => (
              <div key={c.id} className="group flex items-center">
                <button onClick={() => loadConversation(c.id)}>
                  <span className="truncate">{c.title}</span>
                  <em>{relativeTime(c.updatedAt)}</em>
                </button>
                <button
                  className="ib !w-7 flex-none opacity-0 group-hover:opacity-100"
                  aria-label="Sohbeti sil"
                  onClick={async () => {
                    await aiApi.remove(c.id);
                    if (c.id === conversationId) setConversation(null, []);
                    qc.invalidateQueries({ queryKey: ["ai-conversations"] });
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="msgs" ref={msgsRef}>
          {!configured && (
            <div className="card !p-4">
              <div className="lb mb-2">
                <KeyRound /> Gemini API anahtarı gerekli
              </div>
              <p className="m-0 mb-3 text-[12px] text-t2">
                DUI AI, sunucu görevlerini planlamak için Google Gemini kullanır. Anahtar işletim sistemi
                kimlik deposunda saklanır.
              </p>
              <Button variant="primary" onClick={() => go("settings")}>
                Ayarlara git
              </Button>
            </div>
          )}
          {configured && items.length === 0 && (
            <div className="a">
              <div className="who">
                <Sparkles />
                DUI AI
              </div>
              <p>
                {server
                  ? `${server.name} üzerinde ne yapmak istersiniz? Plan çıkarırım, değişiklik yapmadan önce izninize göre onay isterim.`
                  : "Başlamak için bir sunucu seçin."}
              </p>
              {server && (
                <div className="mt-1 flex flex-col gap-1">
                  {[
                    "Sistem sağlığını özetle",
                    "En çok bellek kullanan süreçler hangileri?",
                    "PM2 uygulamalarında hata var mı?",
                  ].map((s) => (
                    <button key={s} className="row !m-0 !h-8 text-t2" onClick={() => setDraft(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <Transcript items={items} serverName={server?.name ?? ""} />
          {thinking && (
            <div className="a">
              <div className="who">
                <Spinner className="!size-3" />
                Düşünüyor…
              </div>
            </div>
          )}
          {error && <div className="res !text-err selectable">{error}</div>}
        </div>
        <div className="inp">
          {attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {attachments.map((a, i) => (
                <span
                  key={a.label}
                  className="flex max-w-full items-center gap-1.5 rounded-lg border border-ln bg-s1 py-0.5 pl-2 pr-0.5 text-[12px] text-t2"
                >
                  <Paperclip className="!size-3.5 flex-none text-ac" />
                  <button
                    type="button"
                    className="min-w-0 truncate hover:text-t1 hover:underline"
                    title={a.source ? "Kaynağa git" : a.label}
                    onClick={() => openAttachmentSource(a.source)}
                  >
                    {a.label}
                  </button>
                  <button className="ib !size-5" aria-label="Eki kaldır" onClick={() => removeAttachment(i)}>
                    <X />
                  </button>
                </span>
              ))}
            </div>
          )}
          {wantsAll && !approveAllOff && (
            <div
              className={cn(
                "mb-2 flex items-start gap-2 rounded-lg border px-2 py-1.5 text-[12px]",
                autoMode ? "border-ac/40 bg-ac/10 text-t1" : "border-ln bg-s1 text-t3",
              )}
            >
              <CheckCheck className="mt-0.5 !size-3.5 flex-none text-ac" />
              <span className="min-w-0 flex-1">
                {autoMode
                  ? "Bu istek için tüm adımlar onaysız çalışacak. Kritik işlemler ve güvenlik incelemesinin tehlikeli bulduğu adımlar yine sorulur."
                  : "“Tümünü onayla” yalnızca “Güven skoruyla otomatik” kipinde geçerlidir; bu istekte adımlar yine onay isteyecek."}
              </span>
              <button
                className="ib !size-5 flex-none"
                aria-label="Tümünü onaylamayı kapat"
                onClick={() => setApproveAllOff(true)}
              >
                <X />
              </button>
            </div>
          )}
          <form
            className="box"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              id="ai-input"
              rows={1}
              value={draft}
              disabled={disabled}
              placeholder={server ? "DUI AI’ya sunucu hakkında sor…" : "Önce bir sunucu seçin"}
              onChange={(e) => {
                setDraft(e.target.value);
                if (!e.target.value.trim()) setApproveAllOff(false);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            {running ? (
              <button
                type="button"
                className="snd"
                aria-label="Durdur"
                onClick={() => conversationId && aiApi.cancel(conversationId)}
              >
                <Square className="!size-3" fill="currentColor" />
              </button>
            ) : (
              <button className="snd" aria-label="Gönder" disabled={disabled || !draft.trim()}>
                <ArrowUp />
              </button>
            )}
          </form>
          <div className="hint !items-center">
            {server ? <ModeMenu serverId={server.id} mode={server.aiMode} /> : <span />}
            <span className="flex items-center gap-3">
              {server && !connected && <span className="text-warn">Sunucu bağlı değil</span>}
              <UsageRing usage={usage} />
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}
