import { useCallback, useMemo, useState, type MouseEvent } from "react";
import type { FileEntry } from "@/types";

/** Explorer-style multi-select: click, ctrl/cmd-click toggle, shift-click range, keyboard moves. */
export function useSelection(entries: FileEntry[]) {
  const [paths, setPaths] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState(0);
  const [cursor, setCursor] = useState(0);

  const selected = useMemo(() => entries.filter((e) => paths.has(e.path)), [entries, paths]);

  const range = useCallback(
    (from: number, to: number) =>
      new Set(entries.slice(Math.min(from, to), Math.max(from, to) + 1).map((e) => e.path)),
    [entries],
  );

  const click = useCallback(
    (ev: MouseEvent, idx: number) => {
      const path = entries[idx]?.path;
      if (!path) return;
      if (ev.shiftKey) {
        setPaths(range(anchor, idx));
      } else if (ev.ctrlKey || ev.metaKey) {
        setPaths((prev) => {
          const next = new Set(prev);
          if (next.has(path)) next.delete(path);
          else next.add(path);
          return next;
        });
        setAnchor(idx);
      } else {
        setPaths(new Set([path]));
        setAnchor(idx);
      }
      setCursor(idx);
    },
    [entries, anchor, range],
  );

  /** Right-click: keep a multi-selection that contains the row, else select only it. */
  const ensure = useCallback(
    (idx: number) => {
      const path = entries[idx]?.path;
      if (!path || paths.has(path)) return;
      setPaths(new Set([path]));
      setAnchor(idx);
      setCursor(idx);
    },
    [entries, paths],
  );

  const move = useCallback(
    (delta: number, extend: boolean) => {
      if (!entries.length) return;
      const idx = Math.max(0, Math.min(entries.length - 1, cursor + delta));
      setCursor(idx);
      if (extend) setPaths(range(anchor, idx));
      else {
        setPaths(new Set([entries[idx].path]));
        setAnchor(idx);
      }
    },
    [entries, cursor, anchor, range],
  );

  const selectAll = useCallback(() => setPaths(new Set(entries.map((e) => e.path))), [entries]);
  const clear = useCallback(() => setPaths(new Set()), []);

  return { paths, selected, cursor, click, ensure, move, selectAll, clear };
}

export type Selection = ReturnType<typeof useSelection>;
