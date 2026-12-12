import Editor, { type OnMount } from "@monaco-editor/react";
import { AlertTriangle, Code2, FileWarning } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, EmptyState, Spinner } from "@/components/ui";
import { useActiveServer, useServerList } from "@/hooks/useActiveServer";
import { useHotkey } from "@/hooks/useHotkey";
import { bytes } from "@/lib/format";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import { ConflictDialog, type ConflictState } from "./ConflictDialog";
import { acknowledgeRemote, askAiAboutTab, formatJson, reloadTab, saveTab } from "./editorActions";
import { isDirty, openInEditor, useEditor, type EditorTab } from "./editorStore";
import { EditorTabs } from "./EditorTabs";
import { useFiles } from "@/features/files/filesStore";
import { EditorToolbar } from "./EditorToolbar";
import { DUI_THEME, EDITOR_OPTIONS, monaco } from "./monacoSetup";
import { useAutosave, useRemoteWatch } from "./useEditorWatchers";

const modelPath = (t: EditorTab) => `inmemory://dui/${encodeURIComponent(t.id)}`;

function Banner({ tone, text, children }: { tone: "warn" | "err"; text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-none items-center gap-3 border-b border-ln bg-s1 px-4 py-2 text-[12px]">
      <AlertTriangle className={tone === "err" ? "text-err" : "text-warn"} />
      <span className="flex-1 text-t2">{text}</span>
      {children}
    </div>
  );
}

export default function EditorPage() {
  const tabs = useEditor((s) => s.tabs);
  const activeId = useEditor((s) => s.activeId);
  const autosave = useEditor((s) => s.autosave);
  const { setActive, close, setContent } = useEditor.getState();
  const { serverId: activeServerId } = useActiveServer();
  const { data: servers = [] } = useServerList();
  const visible = useUi((s) => s.page) === "editor";
  const tab = tabs.find((t) => t.id === activeId) ?? tabs[0];
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [saving, setSaving] = useState(false);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);

  const serverName = useCallback(
    (id: string) => servers.find((s) => s.id === id)?.name ?? "bilinmeyen sunucu",
    [servers],
  );
  const onConflict = useCallback(
    (id: string) => setConflict({ tabId: id, mode: "conflict", showDiff: false }),
    [],
  );
  useRemoteWatch(tab?.id ?? null, visible);
  useAutosave(tab, autosave, onConflict);

  const save = useCallback(async () => {
    if (!tab || tab.binary) return;
    setSaving(true);
    const r = await saveTab(tab.id);
    setSaving(false);
    if (r === "conflict") onConflict(tab.id);
  }, [tab, onConflict]);
  const onSaveKey = useCallback(
    (e: KeyboardEvent) => {
      e.preventDefault();
      void save();
    },
    [save],
  );
  useHotkey("mod+s", onSaveKey, visible);

  // Keep the store's active id valid when the referenced tab vanished.
  useEffect(() => {
    if (tab && tab.id !== activeId) setActive(tab.id);
  }, [tab, activeId, setActive]);

  const onMount: OnMount = (ed) => {
    editorRef.current = ed;
  };

  const closeTab = async (id: string) => {
    const t = useEditor.getState().tabs.find((x) => x.id === id);
    if (!t) return;
    if (isDirty(t)) {
      const ok = await confirm({
        title: "Kaydedilmemiş değişiklikler",
        body: `${t.path} dosyasındaki değişiklikler kaybolacak.`,
        confirmLabel: "Kaydetmeden kapat",
        danger: true,
      });
      if (!ok) return;
    }
    close(id);
    window.setTimeout(() => monaco.editor.getModel(monaco.Uri.parse(modelPath(t)))?.dispose(), 0);
  };

  const reload = async (id = tab?.id) => {
    const t = useEditor.getState().tabs.find((x) => x.id === id);
    if (!t) return;
    if (
      isDirty(t) &&
      !(await confirm({
        title: "Sunucudaki sürüm yüklensin mi?",
        body: "Kaydedilmemiş değişiklikleriniz kaybolacak.",
        confirmLabel: "Yükle",
        danger: true,
      }))
    )
      return;
    setConflict(null);
    await reloadTab(t.id);
  };

  const format = async () => {
    if (!tab || tab.binary) return;
    if (tab.language === "json") {
      const out = formatJson(tab.content);
      if (out == null) toast.err("Biçimlendirilemedi", "Geçerli bir JSON değil");
      else setContent(tab.id, out);
      return;
    }
    const action = editorRef.current?.getAction("editor.action.formatDocument");
    if (action && action.isSupported()) await action.run();
    else toast.info("Biçimlendirici yok", `${tab.language} için yerleşik bir biçimlendirici bulunmuyor.`);
  };

  const overwrite = async () => {
    if (!conflict) return;
    const id = conflict.tabId;
    setConflict(null);
    if ((await saveTab(id, { force: true })) === "conflict") onConflict(id);
  };

  const quickOpen = (path: string) => {
    if (!activeServerId) return toast.err("Sunucu seçilmedi", "Dosya açmak için bir sunucuya bağlanın.");
    void openInEditor(activeServerId, path.startsWith("/") ? path : `/${path}`);
  };

  const openDir = (dir: string) => {
    const sid = tab?.serverId ?? activeServerId;
    if (!sid) return;
    useFiles.getState().setPath(sid, dir);
    useUi.getState().go("files");
  };

  const conflictTab = conflict ? tabs.find((t) => t.id === conflict.tabId) : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <EditorToolbar
        tab={tab}
        saving={saving}
        serverId={tab?.serverId ?? activeServerId}
        onQuickOpen={quickOpen}
        onOpenDir={openDir}
        onSave={save}
        onFormat={format}
        onReload={() => reload()}
        onAskAi={() => tab && askAiAboutTab(tab)}
      />
      {tabs.length > 0 && (
        <EditorTabs
          tabs={tabs}
          activeId={tab?.id ?? null}
          activeServerId={activeServerId}
          serverName={serverName}
          onSelect={setActive}
          onClose={closeTab}
        />
      )}
      {tab?.conflict && (
        <Banner tone="err" text="Kaydetme çakışması: dosya siz açtıktan sonra sunucuda değişti.">
          <Button onClick={() => setConflict({ tabId: tab.id, mode: "conflict", showDiff: false })}>
            Çöz
          </Button>
        </Banner>
      )}
      {tab && !tab.conflict && tab.remoteChanged && (
        <Banner tone="warn" text="Dosya sunucuda değişti">
          <Button onClick={() => setConflict({ tabId: tab.id, mode: "changed", showDiff: true })}>
            Fark
          </Button>
          <Button onClick={() => reload(tab.id)}>Yeniden yükle</Button>
          <Button onClick={() => acknowledgeRemote(tab.id)}>Yoksay</Button>
        </Banner>
      )}
      <div className="relative min-h-0 flex-1">
        {!tab && (
          <EmptyState
            icon={Code2}
            title="Açık dosya yok"
            body="Dosya Yöneticisi'nden bir dosyayı çift tıklayarak açın ya da yukarıya bir yol yazın. Ctrl+S kaydeder, Ctrl+F / Ctrl+H bul ve değiştir."
          />
        )}
        {tab?.binary && (
          <EmptyState
            icon={FileWarning}
            title="İkili dosya"
            body={`${tab.path} metin olarak düzenlenemez (${bytes(tab.size)}). Dosya Yöneticisi'nden indirebilirsiniz.`}
          />
        )}
        {tab && !tab.binary && (
          <Editor
            path={modelPath(tab)}
            language={tab.language}
            value={tab.content}
            theme={DUI_THEME}
            options={EDITOR_OPTIONS}
            loading={<Spinner />}
            onMount={onMount}
            onChange={(v) => setContent(tab.id, v ?? "")}
          />
        )}
      </div>
      {tab && (
        <div className="flex h-7 flex-none items-center gap-4 border-t border-ln px-4 text-[11px] text-t3">
          <span className="mono truncate">
            {serverName(tab.serverId)}:{tab.path}
          </span>
          <span className="ml-auto">{tab.language}</span>
          <span>{bytes(tab.size)}</span>
          <span>{isDirty(tab) ? "Kaydedilmedi" : "Kaydedildi"}</span>
        </div>
      )}
      <ConflictDialog
        state={conflict}
        tab={conflictTab}
        onClose={() => setConflict(null)}
        onOverwrite={overwrite}
        onReload={() => reload(conflict?.tabId)}
        onShowDiff={() => setConflict((c) => (c ? { ...c, showDiff: true } : c))}
      />
    </div>
  );
}
