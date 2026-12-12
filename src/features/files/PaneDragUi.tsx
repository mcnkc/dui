import { ArrowDownToLine, ArrowUpToLine, Files } from "lucide-react";
import { cn } from "@/lib/cn";
import { usePaneDrag, type PaneId } from "./paneDrag";

/** Floating label that follows the pointer during a pane-to-pane drag. */
export function DragGhost() {
  const drag = usePaneDrag((s) => s.drag);
  const over = usePaneDrag((s) => s.over);
  if (!drag) return null;
  const n = drag.paths.length;
  const hint = over === "remote" ? "yükle" : over === "local" ? "indir" : "diğer panele bırakın · Esc iptal";
  return (
    <div
      className="pointer-events-none fixed z-[95] flex items-center gap-2 rounded-lg border border-ln2 bg-s2 px-2.5 py-1 text-[12px] text-t1 shadow-[0_12px_32px_rgba(0,0,0,0.5)]"
      style={{ left: drag.x + 14, top: drag.y + 14 }}
      role="status"
    >
      <Files className="!size-3.5 text-ac" />
      {n} öğe
      <span className="text-t3">{hint}</span>
    </div>
  );
}

/** Drop-target highlight shown on `pane` while items from the other pane hover it. */
export function PaneDropOverlay({ pane, label }: { pane: PaneId; label: string }) {
  const active = usePaneDrag((s) => !!s.drag && s.drag.source !== pane);
  const over = usePaneDrag((s) => s.over === pane);
  if (!active) return null;
  const Icon = pane === "remote" ? ArrowUpToLine : ArrowDownToLine;
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border border-dashed",
        over ? "border-ac bg-black/60" : "border-ln2 bg-transparent",
      )}
    >
      {over && (
        <span className="flex items-center gap-2 text-t1">
          <Icon className="text-ac" />
          {label}
        </span>
      )}
    </div>
  );
}
