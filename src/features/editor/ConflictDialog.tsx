import { DiffEditor } from "@monaco-editor/react";
import { Download, GitCompare, Upload } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, ErrorState, Spinner } from "@/components/ui";
import type { EditorTab } from "./editorStore";
import { fetchRemote } from "./editorActions";
import { DUI_THEME, EDITOR_OPTIONS } from "./monacoSetup";

export interface ConflictState {
  tabId: string;
  /** conflict = save rejected; changed = remote change detected by polling */
  mode: "conflict" | "changed";
  showDiff: boolean;
}

interface Props {
  state: ConflictState | null;
  tab: EditorTab | undefined;
  onClose: () => void;
  onOverwrite: () => void;
  onReload: () => void;
  onShowDiff: () => void;
}

export function ConflictDialog(props: Props) {
  const { state, tab, onClose } = props;
  const open = !!state && !!tab;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      width={state?.showDiff ? 1080 : 520}
      title={state?.mode === "conflict" ? "Kaydetme çakışması" : "Dosya sunucuda değişti"}
      description={
        state?.mode === "conflict"
          ? "Dosya siz açtıktan sonra sunucuda değişti. Değişiklikleriniz henüz kaydedilmedi."
          : "Bu dosyanın sunucudaki kopyası, editöre yüklendikten sonra değiştirildi."
      }
    >
      {open && state && tab && <Body {...props} state={state} tab={tab} />}
    </Dialog>
  );
}

function Body({
  state,
  tab,
  onClose,
  onOverwrite,
  onReload,
  onShowDiff,
}: Props & { state: ConflictState; tab: EditorTab }) {
  const showDiff = state.showDiff;
  // Server copy, fetched fresh each time the diff is shown.
  const remoteQ = useQuery({
    queryKey: ["editor-remote", tab.id],
    queryFn: () => fetchRemote(tab),
    enabled: showDiff,
    staleTime: 0,
    gcTime: 0,
  });
  const remote = remoteQ.data;
  const loading = remoteQ.isFetching;

  return (
    <>
      <div className="mono mb-3 truncate text-[12px] text-t3">{tab.path}</div>
      {showDiff && (
        <div className="overflow-hidden rounded-[10px] border border-ln">
          <div className="flex border-b border-ln bg-s2 text-[12px] text-t3">
            <span className="flex-1 px-3 py-1.5">Sunucudaki sürüm</span>
            <span className="flex-1 px-3 py-1.5">Sizin sürümünüz</span>
          </div>
          {loading && (
            <div className="grid h-[420px] place-items-center">
              <Spinner />
            </div>
          )}
          {remoteQ.error && (
            <ErrorState error={remoteQ.error} onRetry={() => void remoteQ.refetch()} className="!h-[420px]" />
          )}
          {remote && !loading && (
            <DiffEditor
              height={420}
              theme={DUI_THEME}
              language={tab.language}
              original={remote.binary ? "(ikili dosya)" : remote.content}
              modified={tab.content}
              options={{ ...EDITOR_OPTIONS, readOnly: true, renderSideBySide: true, originalEditable: false }}
            />
          )}
        </div>
      )}
      <div className="btns mt-5">
        {!showDiff && (
          <Button icon={<GitCompare />} onClick={onShowDiff}>
            Farkı göster
          </Button>
        )}
        <Button icon={<Download />} onClick={onReload}>
          Sunucudakini yükle
        </Button>
        <Button variant="danger" icon={<Upload />} onClick={onOverwrite}>
          Üzerine yaz
        </Button>
        <Button onClick={onClose}>İptal</Button>
      </div>
    </>
  );
}
