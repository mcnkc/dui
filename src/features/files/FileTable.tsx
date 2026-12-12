import { ArrowDown, ArrowUp } from "lucide-react";
import type { KeyboardEvent, PointerEvent } from "react";
import { cn } from "@/lib/cn";
import { bytes, unixTime } from "@/lib/format";
import type { FileEntry } from "@/types";
import { entryIcon, isDirLike, octal, type SortKey, type SortState } from "./fileUtils";
import type { Selection } from "./useSelection";

interface Props {
  entries: FileEntry[];
  sel: Selection;
  sort: SortState;
  onSort: (s: SortState) => void;
  onOpen: (e: FileEntry) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  /** remote pane shows permissions + owner */
  owner?: (e: FileEntry) => string;
  /** starts a pointer drag (see paneDrag.ts); `ensure` selects the row if needed */
  onRowPointerDown?: (ev: PointerEvent, entry: FileEntry, index: number) => void;
  label: string;
}

const COLS: { key: SortKey; label: string; remoteOnly?: boolean; className?: string }[] = [
  { key: "name", label: "Ad", className: "w-full" },
  { key: "size", label: "Boyut", className: "text-right" },
  { key: "mode", label: "İzinler", remoteOnly: true },
  { key: "owner", label: "Sahip", remoteOnly: true },
  { key: "mtime", label: "Değiştirilme" },
];

export function FileTable({
  entries,
  sel,
  sort,
  onSort,
  onOpen,
  onKeyDown,
  owner,
  onRowPointerDown,
  label,
}: Props) {
  const cols = COLS.filter((c) => !c.remoteOnly || owner);
  return (
    <div
      className="min-h-0 flex-1 overflow-auto outline-none"
      tabIndex={0}
      role="grid"
      aria-label={label}
      aria-multiselectable="true"
      onKeyDown={onKeyDown}
      onClick={(e) => e.target === e.currentTarget && sel.clear()}
      onContextMenu={(e) => !(e.target as HTMLElement).closest("tbody tr") && sel.clear()}
    >
      <table className="tbl">
        <thead>
          <tr>
            {cols.map((c) => (
              <th
                key={c.key}
                className={c.className}
                aria-sort={sort.key === c.key ? (sort.asc ? "ascending" : "descending") : "none"}
              >
                <button
                  type="button"
                  className={cn(
                    "inline-flex items-center gap-1 hover:text-t1 [&_svg]:!size-3",
                    sort.key === c.key && "text-t1",
                  )}
                  onClick={() => onSort({ key: c.key, asc: sort.key === c.key ? !sort.asc : true })}
                >
                  {c.label}
                  {sort.key === c.key && (sort.asc ? <ArrowUp /> : <ArrowDown />)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((e, i) => {
            const Icon = entryIcon(e);
            const selected = sel.paths.has(e.path);
            return (
              <tr
                key={e.path}
                className={cn("cursor-default", selected && "sel", e.hidden && "opacity-70")}
                aria-selected={selected}
                onPointerDown={(ev) => onRowPointerDown?.(ev, e, i)}
                onClick={(ev) => sel.click(ev, i)}
                onDoubleClick={() => onOpen(e)}
                onContextMenu={() => sel.ensure(i)}
              >
                <td className="max-w-0">
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon className={isDirLike(e) ? "text-t2" : "text-t3"} />
                    <span className="truncate">{e.name}</span>
                    {e.linkTarget && (
                      <span className="mono truncate text-[11px] text-t3">→ {e.linkTarget}</span>
                    )}
                  </span>
                </td>
                <td className="mono text-right text-[12px] text-t3">{isDirLike(e) ? "—" : bytes(e.size)}</td>
                {owner && (
                  <>
                    <td className="mono text-[12px] text-t3">
                      {e.permissions} <span className="text-t2">{octal(e.mode)}</span>
                    </td>
                    <td className="text-[12px] text-t3">{owner(e)}</td>
                  </>
                )}
                <td className="text-[12px] text-t3">{unixTime(e.mtime)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
