import type { PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";

/**
 * Pointer-based drag between the local and remote panes. HTML5 drag & drop is not
 * used because Tauri's `dragDropEnabled` (needed for OS file drops) swallows it on Windows.
 */
export type PaneId = "local" | "remote";

interface DragState {
  source: PaneId;
  paths: string[];
  x: number;
  y: number;
}

interface PaneDragStore {
  drag: DragState | null;
  over: PaneId | null;
}

export const usePaneDrag = create<PaneDragStore>(() => ({ drag: null, over: null }));

type DropHandler = (paths: string[]) => void;
const handlers: Partial<Record<PaneId, DropHandler>> = {};

/** Register the handler called when items from the other pane are dropped on `pane`. */
export function setDropHandler(pane: PaneId, fn: DropHandler | undefined) {
  handlers[pane] = fn;
}

const THRESHOLD = 5;

function paneAt(x: number, y: number): PaneId | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-pane]");
  const v = el?.dataset.dropPane;
  return v === "local" || v === "remote" ? v : null;
}

/**
 * Call from a row's pointerdown. The drag starts once the pointer moves past a small
 * threshold; `begin` returns the paths to drag (and may update the selection).
 */
export function startPaneDrag(e: ReactPointerEvent, source: PaneId, begin: () => string[]) {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const sx = e.clientX;
  const sy = e.clientY;
  let started = false;

  const finish = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", onKey, true);
    usePaneDrag.setState({ drag: null, over: null });
  };
  const cancel = () => {
    if (started) swallowNextClick();
    finish();
  };
  const onMove = (ev: PointerEvent) => {
    if (!started) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < THRESHOLD) return;
      const paths = begin();
      if (!paths.length) return finish();
      started = true;
      usePaneDrag.setState({ drag: { source, paths, x: ev.clientX, y: ev.clientY } });
    }
    const over = paneAt(ev.clientX, ev.clientY);
    usePaneDrag.setState((s) => ({
      drag: s.drag && { ...s.drag, x: ev.clientX, y: ev.clientY },
      over: over === source ? null : over,
    }));
  };
  const onUp = () => {
    const { drag, over } = usePaneDrag.getState();
    const wasStarted = started;
    cancel();
    if (wasStarted && drag && over && over !== source) handlers[over]?.(drag.paths);
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !started) return;
    ev.preventDefault();
    ev.stopPropagation();
    cancel();
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", onKey, true);
}

/** The click that follows a drag's pointerup must not change the selection. */
function swallowNextClick() {
  const stop = (ev: MouseEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  // If no click follows (pointerup outside the origin element), drop the guard.
  window.setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
}
