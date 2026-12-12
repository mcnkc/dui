import { Columns2, Download, History, Plus, Search, Sparkles, SquareCode, X } from "lucide-react";
import { IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ServerProfile } from "@/types";
import { askAiActive, closeTab, exportActive, splitTab } from "./actions";
import { useTerm, type PaneStatus, type TermTab } from "./termStore";

export type SidePanel = "history" | "snippets" | null;

function tabDot(tab: TermTab, status: Record<string, PaneStatus>) {
  const st = tab.panes.map((p) => status[p] ?? "idle");
  if (st.every((s) => s === "open")) return "";
  if (st.some((s) => s === "closed")) return "off";
  return "warn";
}

interface Props {
  servers: ServerProfile[];
  canCreate: boolean;
  createHint: string;
  onNew: () => void;
  panel: SidePanel;
  onPanel: (p: SidePanel) => void;
}

export function TabBar({ servers, canCreate, createHint, onNew, panel, onPanel }: Props) {
  const { tabs, activeTab, status, focus, setSearchOpen } = useTerm();
  const name = (id: string) => servers.find((s) => s.id === id)?.name ?? "Sunucu";
  const current = tabs.find((t) => t.id === activeTab);
  const label = (t: TermTab) => {
    const same = tabs.filter((x) => x.serverId === t.serverId);
    return same.length > 1 ? `${name(t.serverId)} · ${same.indexOf(t) + 1}` : name(t.serverId);
  };
  const curName = current ? name(current.serverId) : "";

  return (
    <div className="tabs items-center pr-2">
      <div
        className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
        role="tablist"
        aria-label="Terminal sekmeleri"
      >
        {tabs.map((t) => (
          <div key={t.id} className={cn("tab group flex-none gap-2 pr-1", t.id === activeTab && "on")}>
            <button
              role="tab"
              aria-selected={t.id === activeTab}
              className="flex items-center gap-2"
              onClick={() => focus(t.id)}
            >
              <b className={cn("dot", tabDot(t, status))} />
              <span className="max-w-40 truncate">{label(t)}</span>
              {t.panes.length > 1 && <Columns2 className="text-t3" />}
            </button>
            <button
              className="grid size-5 place-items-center rounded text-t3 opacity-60 hover:bg-s3 hover:text-t1 group-hover:opacity-100"
              aria-label={`${label(t)} sekmesini kapat`}
              onClick={() => closeTab(t.id)}
            >
              <X className="size-3.5!" />
            </button>
          </div>
        ))}
        <IconButton
          label={canCreate ? "Yeni terminal" : createHint}
          disabled={!canCreate}
          onClick={onNew}
          className="ml-1"
        >
          <Plus />
        </IconButton>
      </div>
      <div className="flex flex-none items-center gap-0.5 pl-2">
        <IconButton
          label="Bölünmüş görünüm"
          disabled={!current || current.panes.length > 1}
          onClick={() => current && splitTab(current.id)}
        >
          <Columns2 />
        </IconButton>
        <IconButton label="Ara (Ctrl+Shift+F)" disabled={!current} onClick={() => setSearchOpen(true)}>
          <Search />
        </IconButton>
        <IconButton label="Çıktıyı dışa aktar" disabled={!current} onClick={() => void exportActive(curName)}>
          <Download />
        </IconButton>
        <IconButton label="AI'ya sor" disabled={!current} onClick={() => askAiActive(curName)}>
          <Sparkles />
        </IconButton>
        <span className="mx-1 h-4 w-px bg-ln" />
        <IconButton
          label="Komut geçmişi"
          active={panel === "history"}
          onClick={() => onPanel(panel === "history" ? null : "history")}
        >
          <History />
        </IconButton>
        <IconButton
          label="Komut parçacıkları"
          active={panel === "snippets"}
          onClick={() => onPanel(panel === "snippets" ? null : "snippets")}
        >
          <SquareCode />
        </IconButton>
      </div>
    </div>
  );
}
