import { useQuery } from "@tanstack/react-query";
import { ArrowUp, HardDrive, Monitor, RefreshCw, Upload } from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { EmptyState, ErrorState, IconButton, LoadingRows, Select } from "@/components/ui";
import { localApi } from "@/services/general";
import type { FileEntry } from "@/types";
import { useFiles } from "./filesStore";
import { FileTable } from "./FileTable";
import { isDirLike, sortEntries, type SortState, isBackupFile } from "./fileUtils";
import { setDropHandler, startPaneDrag } from "./paneDrag";
import { PaneDropOverlay } from "./PaneDragUi";
import { PathBar } from "./PathBar";
import { useSelection } from "./useSelection";

interface Props {
  /** upload local paths into the current remote directory */
  onUpload: (paths: string[]) => void;
  /** download remote paths into a local directory */
  onDownload: (remotePaths: string[], localDir: string) => void;
}

const noOwner = () => "";

export function LocalPane({ onUpload, onDownload }: Props) {
  const localPath = useFiles((s) => s.localPath);
  const setLocalPath = useFiles((s) => s.setLocalPath);
  const showHidden = useFiles((s) => s.showHidden);
  const showBackups = useFiles((s) => s.showBackups);
  const home = useQuery({
    queryKey: ["local-home"],
    queryFn: localApi.home,
    staleTime: Infinity,
    enabled: !localPath,
  });
  const roots = useQuery({ queryKey: ["local-roots"], queryFn: localApi.roots, staleTime: 60_000 });
  const path = localPath ?? home.data ?? null;
  const list = useQuery({
    queryKey: ["local", path],
    queryFn: () => localApi.list(path ?? ""),
    enabled: !!path,
  });
  const [sort, setSort] = useState<SortState>({ key: "name", asc: true });
  const entries = useMemo(
    () =>
      sortEntries(
        (list.data ?? []).filter((e) => (showHidden || !e.hidden) && (showBackups || !isBackupFile(e.name))),
        sort,
        noOwner,
      ),
    [list.data, showHidden, showBackups, sort],
  );
  const sel = useSelection(entries);
  const { clear } = sel;
  const sep = path?.includes("\\") ? "\\" : "/";

  useEffect(() => clear(), [path, clear]);

  const up = async () => {
    if (!path) return;
    const parent = await localApi.parent(path).catch(() => null);
    if (parent && parent !== path) setLocalPath(parent);
  };
  const open = (e: FileEntry) => isDirLike(e) && setLocalPath(e.path);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const one = sel.selected.length === 1 ? sel.selected[0] : null;
    if (e.key === "Enter" && one) open(one);
    else if (e.key === "Backspace") void up();
    else if (e.key === "a" && (e.ctrlKey || e.metaKey)) sel.selectAll();
    else if (e.key === "ArrowDown") sel.move(1, e.shiftKey);
    else if (e.key === "ArrowUp") sel.move(-1, e.shiftKey);
    else return;
    e.preventDefault();
  };

  const onRowPointerDown = (ev: PointerEvent, entry: FileEntry, i: number) =>
    startPaneDrag(ev, "local", () => {
      if (!sel.paths.has(entry.path)) {
        sel.ensure(i);
        return [entry.path];
      }
      return sel.selected.map((x) => x.path);
    });

  // Items dragged from the remote pane download into this folder.
  useEffect(() => {
    setDropHandler("local", path ? (paths) => onDownload(paths, path) : undefined);
    return () => setDropHandler("local", undefined);
  }, [path, onDownload]);

  return (
    <div
      className="relative flex min-h-0 w-[42%] min-w-[280px] flex-none flex-col border-r border-ln"
      data-drop-pane="local"
    >
      <div className="toolbar gap-1.5">
        <Monitor className="text-t3" aria-label="Yerel" />
        <IconButton label="Üst dizin" onClick={() => void up()}>
          <ArrowUp />
        </IconButton>
        <IconButton label="Yenile" onClick={() => void list.refetch()}>
          <RefreshCw className={list.isFetching ? "spin" : undefined} />
        </IconButton>
        {roots.data && roots.data.length > 1 && (
          <Select
            className="!h-7 !w-16 text-[12px]"
            aria-label="Sürücü"
            value=""
            onChange={(e) => e.target.value && setLocalPath(e.target.value)}
          >
            <option value="">{path?.slice(0, 2) ?? ""}</option>
            {roots.data.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        )}
        {path && <PathBar path={path} sep={sep} historyKey="local" onNavigate={setLocalPath} />}
        <IconButton
          label="Seçilenleri uzak dizine yükle"
          disabled={!sel.selected.length}
          onClick={() => onUpload(sel.selected.map((e) => e.path))}
        >
          <Upload />
        </IconButton>
      </div>
      {(list.isLoading || (!path && home.isLoading)) && <LoadingRows />}
      {(list.error || home.error) && (
        <ErrorState error={list.error ?? home.error} onRetry={() => void list.refetch()} />
      )}
      {list.data &&
        (entries.length === 0 ? (
          <EmptyState icon={HardDrive} title="Klasör boş" />
        ) : (
          <FileTable
            entries={entries}
            sel={sel}
            sort={sort}
            onSort={setSort}
            onOpen={open}
            onKeyDown={onKey}
            onRowPointerDown={onRowPointerDown}
            label="Yerel dosyalar"
          />
        ))}
      <PaneDropOverlay pane="local" label="Bu klasöre indir" />
    </div>
  );
}
