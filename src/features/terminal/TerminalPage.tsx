import "@xterm/xterm/css/xterm.css";
import { Plus, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, EmptyState, IconButton, TabPanel, Tabs } from "@/components/ui";
import { ConnectGate } from "@/features/servers/ConnectGate";
import { useActiveServer } from "@/hooks/useActiveServer";
import { cn } from "@/lib/cn";
import { useUi } from "@/stores/ui";
import { activeSession, insertActive, newTab } from "./actions";
import { useTermBus } from "./bus";
import { HistoryPanel } from "./HistoryPanel";
import { SearchBar } from "./SearchBar";
import { SnippetsPanel } from "./SnippetsPanel";
import { TabBar, type SidePanel } from "./TabBar";
import { TermPane } from "./TermPane";
import { useTerm } from "./termStore";

function StartTerminal({ onOpen }: { onOpen: () => void }) {
  return (
    <EmptyState
      icon={SquareTerminal}
      title="Açık terminal yok"
      body="Aktif sunucuda yeni bir etkileşimli SSH oturumu başlatın."
      action={
        <Button variant="primary" icon={<Plus />} onClick={onOpen}>
          Yeni terminal
        </Button>
      }
    />
  );
}

export default function TerminalPage() {
  const { servers, serverId, connected, server } = useActiveServer();
  const { tabs, activeTab, searchOpen } = useTerm();
  const visible = useUi((s) => s.page === "terminal");
  const pending = useTermBus((s) => s.pending);
  const [panel, setPanel] = useState<SidePanel>(null);
  const autoOpened = useRef(false);

  const open = () => {
    if (serverId && connected) newTab(serverId).focus();
  };

  // First visit: open a session on the active server automatically.
  useEffect(() => {
    if (autoOpened.current || !serverId || !connected) return;
    autoOpened.current = true;
    if (useTerm.getState().tabs.length === 0) newTab(serverId);
  }, [serverId, connected]);

  // Commands handed over from elsewhere (palette, processes page, …).
  useEffect(() => {
    const onInsert = (e: Event) => {
      const detail = (e as CustomEvent<unknown>).detail;
      if (typeof detail === "string" && detail) useTermBus.getState().setPending(detail);
    };
    window.addEventListener("dui:terminal-insert", onInsert);
    return () => window.removeEventListener("dui:terminal-insert", onInsert);
  }, []);

  useEffect(() => {
    if (!pending) return;
    const want = useTermBus.getState().pendingServer;
    const term = useTerm.getState();
    const activeServer = term.tabs.find((t) => t.id === term.activeTab)?.serverId;
    if (!activeSession() || (want && activeServer !== want)) {
      if (!serverId || !connected) return; // wait until a session can be opened
      if (want && want !== serverId) {
        useTermBus.getState().setPending(null); // never type into another server's shell
        return;
      }
      newTab(serverId);
    }
    insertActive(pending);
    useTermBus.getState().setPending(null);
  }, [pending, serverId, connected]);

  // Refocus (and refit) when the page becomes visible again.
  useEffect(() => {
    if (!visible) return;
    const id = requestAnimationFrame(() => {
      const s = activeSession();
      s?.refit();
      s?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [visible, activeTab]);

  const current = tabs.find((t) => t.id === activeTab);
  const panelServer = current?.serverId ?? serverId;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TabBar
        servers={servers}
        canCreate={!!serverId && connected}
        createHint={server ? `${server.name} bağlı değil` : "Sunucu seçilmedi"}
        onNew={open}
        panel={panel}
        onPanel={setPanel}
      />
      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-w-0 flex-1 flex-col bg-s0">
          {searchOpen && current && <SearchBar key={current.id} />}
          {tabs.map((t) => (
            <div key={t.id} className={cn("flex min-h-0 flex-1", t.id !== activeTab && "hidden")}>
              {t.panes.map((p) => (
                <TermPane key={p} tabId={t.id} paneKey={p} split={t.panes.length > 1} />
              ))}
            </div>
          ))}
          {tabs.length === 0 && (
            <ConnectGate feature="Terminal">
              <StartTerminal onOpen={open} />
            </ConnectGate>
          )}
        </div>
        {panel && (
          <aside className="flex w-[300px] flex-none flex-col border-l border-ln bg-s0">
            <Tabs
              value={panel}
              onValueChange={(v) => setPanel(v as SidePanel)}
              tabs={[
                { id: "history", label: "Geçmiş" },
                { id: "snippets", label: "Parçacıklar" },
              ]}
              right={
                <IconButton label="Paneli kapat" onClick={() => setPanel(null)}>
                  <X />
                </IconButton>
              }
            >
              <TabPanel value="history" className="flex flex-col overflow-hidden">
                <HistoryPanel serverId={panelServer} />
              </TabPanel>
              <TabPanel value="snippets" className="flex flex-col overflow-hidden">
                <SnippetsPanel serverId={panelServer} />
              </TabPanel>
            </Tabs>
          </aside>
        )}
      </div>
    </div>
  );
}
