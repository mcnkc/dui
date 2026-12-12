import { Search, Sparkles } from "lucide-react";
import { useActiveServer } from "@/hooks/useActiveServer";
import { modKey } from "@/lib/platform";
import { PAGE_TITLES, useUi } from "@/stores/ui";

export function TopBar() {
  const page = useUi((s) => s.page);
  const aiOpen = useUi((s) => s.aiOpen);
  const toggleAi = useUi((s) => s.toggleAi);
  const setPalette = useUi((s) => s.setPalette);
  const { server } = useActiveServer();
  return (
    <header className="top">
      <span className="crumb">
        {server ? `${server.name} / ` : ""}
        <b>{PAGE_TITLES[page]}</b>
      </span>
      <span className="flex-1" />
      <button className="kbd" onClick={() => setPalette(true)}>
        <Search />
        Ara<span>{modKey === "⌘" ? "⌘K" : "Ctrl K"}</span>
      </button>
      <button
        className={aiOpen ? "ib on" : "ib"}
        aria-label="DUI AI’yı aç/kapat"
        title="DUI AI"
        aria-pressed={aiOpen}
        onClick={toggleAi}
      >
        <Sparkles />
      </button>
    </header>
  );
}
