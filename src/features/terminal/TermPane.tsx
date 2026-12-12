import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { closePane } from "./actions";
import { sessions } from "./session";
import { useTerm } from "./termStore";

/** Lends a host element to a PaneSession and keeps it fitted to its size. */
export function TermPane({ tabId, paneKey, split }: { tabId: string; paneKey: string; split: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const active = useTerm((s) => s.activePane === paneKey);
  const focus = useTerm((s) => s.focus);

  useEffect(() => {
    const s = sessions.get(paneKey);
    const el = host.current;
    if (!s || !el) return;
    s.onSearchKey = () => useTerm.getState().setSearchOpen(true);
    void s.mount(el);
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => s.refit());
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paneKey]);

  return (
    <div
      className={cn(
        "relative min-h-0 min-w-0 flex-1",
        split && "border-ln not-first:border-l",
        split && active && "shadow-[inset_0_2px_0_var(--ac)]",
      )}
      onMouseDownCapture={() => focus(tabId, paneKey)}
      onFocusCapture={() => focus(tabId, paneKey)}
    >
      <div ref={host} className="absolute inset-0 py-2 pl-3 pr-1" />
      {split && (
        <IconButton
          label="Bölmeyi kapat"
          className="absolute right-2 top-2 z-10 size-6 bg-s0"
          onClick={() => closePane(tabId, paneKey)}
        >
          <X />
        </IconButton>
      )}
    </div>
  );
}
