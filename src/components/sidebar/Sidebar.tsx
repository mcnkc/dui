import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useCallback, useState, type MouseEvent } from "react";
import { cn } from "@/lib/cn";
import { useUi } from "@/stores/ui";
import { BOTTOM_NAV, NAV, type NavItemDef } from "./nav";
import { ServerSwitcher } from "./ServerSwitcher";

function NavButton({ item }: { item: NavItemDef }) {
  const page = useUi((s) => s.page);
  const go = useUi((s) => s.go);
  const on = page === item.id;
  const Icon = item.icon;
  return (
    <button
      className={cn("nav", on && "on")}
      data-tip={item.label}
      aria-current={on ? "page" : undefined}
      onClick={() => go(item.id)}
    >
      <Icon />
      <span className="tx">{item.label}</span>
    </button>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="#f5f5f5"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M6 4.5h4.5a7.5 7.5 0 0 1 0 15H6z" />
        <path d="M10.5 12h.01" strokeWidth="3" />
      </svg>
    </span>
  );
}

export function Sidebar() {
  const open = useUi((s) => s.sidebarOpen);
  const toggle = useUi((s) => s.toggleSidebar);
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);

  // Tooltips appear only for the collapsed sidebar (and the toggle button), as in the reference.
  const onOver = useCallback(
    (e: MouseEvent) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
      if (!t || (open && !t.classList.contains("tsb"))) return setTip(null);
      const r = t.getBoundingClientRect();
      setTip({ text: t.dataset.tip ?? "", x: r.right + 10, y: r.top + r.height / 2 - 12 });
    },
    [open],
  );

  return (
    <aside
      className={cn("sb", !open && "c")}
      aria-label="Ana menü"
      onMouseOver={onOver}
      onMouseLeave={() => setTip(null)}
    >
      <div className="bh">
        <span className="brand" aria-label="DUI">
          <Logo />
          <span className="tx bn">DUI</span>
          <span className="tx bm">Sunucu</span>
        </span>
        <button
          className="ib tsb"
          aria-label="Kenar çubuğunu aç/kapat"
          data-tip={open ? "Kenar çubuğunu daralt" : "Kenar çubuğunu genişlet"}
          onClick={() => {
            toggle();
            setTip(null);
          }}
        >
          {open ? <PanelLeftClose /> : <PanelLeftOpen />}
        </button>
      </div>
      <ServerSwitcher />
      <nav className="navs">
        {NAV.map(([section, items]) => (
          <div key={section} className="navs">
            <div className="sec">
              <span>{section}</span>
            </div>
            {items.map((i) => (
              <NavButton key={i.id} item={i} />
            ))}
          </div>
        ))}
      </nav>
      <div className="navs bot">
        {BOTTOM_NAV.map((i) => (
          <NavButton key={i.id} item={i} />
        ))}
      </div>
      {tip && (
        <div className="tip" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </div>
      )}
    </aside>
  );
}
