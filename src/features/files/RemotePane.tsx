import { FolderOpen, Home, UploadCloud } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Button, ContextMenu, EmptyState, ErrorState, LoadingRows } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { filesApi } from "@/services/files";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import type { FileEntry } from "@/types";
import { FileDialogs } from "./FileDialogs";
import { buildFileMenu } from "./fileMenu";
import { useFiles } from "./filesStore";
import { FilesToolbar } from "./FilesToolbar";
import { FileTable } from "./FileTable";
import { parentRemote, sortEntries, type SortState, isBackupFile } from "./fileUtils";
import { setDropHandler, startPaneDrag } from "./paneDrag";
import { PaneDropOverlay } from "./PaneDragUi";
import { SearchPanel } from "./SearchPanel";
import { useFileActions } from "./useFileActions";
import { useOsDrop } from "./useOsDrop";
import { useSelection } from "./useSelection";

export function RemotePane({ serverId }: { serverId: string }) {
  const stored = useFiles((s) => s.paths[serverId]);
  const setPath = useFiles((s) => s.setPath);
  const showHidden = useFiles((s) => s.showHidden);
  const showBackups = useFiles((s) => s.showBackups);
  const searchOpen = useFiles((s) => s.searchOpen);
  const openDialog = useFiles((s) => s.openDialog);
  const visible = useUi((s) => s.page) === "files";
  const home = useServerQuery(["files-home"], filesApi.home, { enabled: !stored, staleTime: Infinity });
  const cwd = stored ?? home.data ?? null;
  // Remember the resolved home so other panes (local pane uploads) see the remote cwd.
  useEffect(() => {
    if (!stored && home.data) setPath(serverId, home.data);
  }, [stored, home.data, serverId, setPath]);
  const list = useServerQuery(["files", cwd], (id) => filesApi.list(id, cwd ?? "/"), { enabled: !!cwd });
  const ids = useServerQuery(["id-names"], filesApi.idNames, { staleTime: 300_000 });
  const [sort, setSort] = useState<SortState>({ key: "name", asc: true });

  const owner = useCallback(
    (e: FileEntry) => (e.uid == null ? "—" : (ids.data?.users[String(e.uid)] ?? String(e.uid))),
    [ids.data],
  );
  const entries = useMemo(
    () =>
      sortEntries(
        (list.data ?? []).filter((e) => (showHidden || !e.hidden) && (showBackups || !isBackupFile(e.name))),
        sort,
        owner,
      ),
    [list.data, showHidden, showBackups, sort, owner],
  );
  const sel = useSelection(entries);
  const { clear } = sel;
  const setSelection = useFiles((s) => s.setSelection);
  useEffect(() => {
    setSelection(sel.selected.map((e) => e.path));
  }, [sel.selected, setSelection]);

  const navigate = useCallback(
    (p: string) => {
      setPath(serverId, p);
      clear();
    },
    [serverId, setPath, clear],
  );
  const actions = useFileActions(serverId, cwd ?? "/", navigate);
  const up = () => cwd && cwd !== "/" && navigate(parentRemote(cwd));
  const osHover = useOsDrop(visible && !!cwd, (paths) => void actions.upload(paths));

  const goHome = async () => {
    try {
      navigate(await filesApi.home(serverId));
    } catch (e) {
      toast.err("Ana dizin alınamadı", errorMessage(e));
    }
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const one = sel.selected.length === 1 ? sel.selected[0] : null;
    if (e.key === "Enter" && one) actions.openEntry(one);
    else if (e.key === "Delete" && sel.selected.length) void actions.remove(sel.selected);
    else if (e.key === "F2" && one) openDialog({ kind: "name", mode: "rename", entry: one });
    else if (e.key === "Backspace") up();
    else if (e.key === "a" && (e.ctrlKey || e.metaKey)) sel.selectAll();
    else if (e.key === "ArrowDown") sel.move(1, e.shiftKey);
    else if (e.key === "ArrowUp") sel.move(-1, e.shiftKey);
    else if (e.key === "Escape") sel.clear();
    else return;
    e.preventDefault();
  };

  const onRowPointerDown = (ev: PointerEvent, entry: FileEntry, i: number) =>
    startPaneDrag(ev, "remote", () => {
      if (!sel.paths.has(entry.path)) {
        sel.ensure(i);
        return [entry.path];
      }
      return sel.selected.map((x) => x.path);
    });

  // Items dragged from the local pane upload into the current directory.
  useEffect(() => {
    setDropHandler("remote", (paths) => void actions.upload(paths));
    return () => setDropHandler("remote", undefined);
  }, [actions]);

  if (!cwd) {
    if (home.error) return <ErrorState error={home.error} onRetry={() => void home.refetch()} />;
    return <LoadingRows />;
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-drop-pane="remote">
      <FilesToolbar
        cwd={cwd}
        serverId={serverId}
        selected={sel.selected}
        refreshing={list.isFetching}
        actions={actions}
        onNavigate={navigate}
        onUp={up}
      />
      {searchOpen && <SearchPanel serverId={serverId} cwd={cwd} onReveal={navigate} />}
      {list.isLoading && <LoadingRows />}
      {list.error && (
        <EmptyState
          icon={FolderOpen}
          title="Dizin okunamadı"
          body={<span className="selectable break-words">{errorMessage(list.error)}</span>}
          action={
            <div className="flex gap-2">
              <Button onClick={() => void list.refetch()}>Tekrar dene</Button>
              <Button icon={<Home />} onClick={goHome}>
                Ana dizine git
              </Button>
            </div>
          }
        />
      )}
      {list.data && (
        <ContextMenu items={buildFileMenu(sel.selected, actions, openDialog, serverId)}>
          <div className="flex min-h-0 flex-1 flex-col">
            {entries.length === 0 ? (
              <EmptyState
                icon={FolderOpen}
                title="Bu dizin boş"
                body={
                  list.data.length
                    ? "Yalnızca gizli dosyalar var; göstermek için göz simgesini kullanın."
                    : "Dosya sürükleyip bırakarak yükleyebilirsiniz."
                }
              />
            ) : (
              <FileTable
                entries={entries}
                sel={sel}
                sort={sort}
                onSort={setSort}
                onOpen={actions.openEntry}
                onKeyDown={onKey}
                owner={owner}
                onRowPointerDown={onRowPointerDown}
                label="Uzak dosyalar"
              />
            )}
          </div>
        </ContextMenu>
      )}
      {list.data && (
        <div className="flex h-7 flex-none items-center gap-3 border-t border-ln px-4 text-[11px] text-t3">
          <span>{entries.length} öğe</span>
          {sel.selected.length > 0 && <span>{sel.selected.length} seçili</span>}
          <span className="mono ml-auto truncate">{cwd}</span>
        </div>
      )}
      <div
        className={cn(
          "pointer-events-none absolute inset-2 z-10 hidden place-items-center rounded-xl border border-dashed border-ac bg-black/60",
          osHover && "grid",
        )}
      >
        <div className="flex flex-col items-center gap-2 text-t1">
          <UploadCloud className="!size-6 text-ac" />
          <span>{cwd} dizinine yüklemek için bırakın</span>
        </div>
      </div>
      <PaneDropOverlay pane="remote" label={`${cwd} dizinine yükle`} />
      <FileDialogs serverId={serverId} cwd={cwd} actions={actions} />
    </div>
  );
}
