import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useEffect, useRef, useState } from "react";
import { inTauri } from "@/lib/ipc";

/**
 * Files dragged in from the OS (Explorer / Finder). Tauri delivers absolute paths;
 * `onDrop` is read through a ref so the listener is registered only once per enable.
 */
export function useOsDrop(enabled: boolean, onDrop: (paths: string[]) => void) {
  const [hovering, setHovering] = useState(false);
  const cb = useRef(onDrop);
  useEffect(() => {
    cb.current = onDrop;
  }, [onDrop]);

  useEffect(() => {
    if (!enabled || !inTauri) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    getCurrentWebviewWindow()
      .onDragDropEvent((ev) => {
        const p = ev.payload;
        if (p.type === "enter") setHovering(p.paths.length > 0);
        else if (p.type === "leave") setHovering(false);
        else if (p.type === "drop") {
          setHovering(false);
          if (p.paths.length) cb.current(p.paths);
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
      setHovering(false);
    };
  }, [enabled]);

  return hovering;
}
