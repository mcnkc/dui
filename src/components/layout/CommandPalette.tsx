import { useQuery } from "@tanstack/react-query";
import {
  MessageSquare,
  PanelLeft,
  Plug,
  Plus,
  Search,
  Server,
  Sparkles,
  SquareTerminal,
  Unplug,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ALL_NAV } from "@/components/sidebar/nav";
import { useServerDialog } from "@/features/servers/serverDialog";
import { connectWithVerification } from "@/features/servers/useConnect";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useHotkey } from "@/hooks/useHotkey";
import { cn } from "@/lib/cn";
import { maskHost } from "@/lib/format";
import { snippetsApi } from "@/services/general";
import { serversApi } from "@/services/servers";
import { useServers } from "@/stores/servers";
import { useUi } from "@/stores/ui";
import { sendToTerminal } from "@/features/terminal/bus";

interface Item {
  group: string;
  label: string;
  icon: ReactNode;
  hint?: string;
  run: () => void;
}

export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPalette);
  const { go, toggleSidebar, toggleAi, setAiOpen } = useUi.getState();
  const { server, servers, connected } = useActiveServer();
  const setActive = useServers((s) => s.setActive);
  const openNew = useServerDialog((s) => s.openNew);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const { data: snippets = [] } = useQuery({
    queryKey: ["snippets", server?.id ?? null],
    queryFn: () => snippetsApi.list(server?.id),
    enabled: open,
  });

  useHotkey("mod+k", (e) => {
    e.preventDefault();
    setOpen(!useUi.getState().paletteOpen);
  });

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...ALL_NAV.map((n) => ({ group: "Sayfalar", label: n.label, icon: <n.icon />, run: () => go(n.id) })),
      { group: "Eylemler", label: "Kenar çubuğunu aç/kapat", icon: <PanelLeft />, run: toggleSidebar },
      { group: "Eylemler", label: "DUI AI panelini aç/kapat", icon: <Sparkles />, run: toggleAi },
      {
        group: "Eylemler",
        label: "DUI AI’ya sor…",
        icon: <MessageSquare />,
        run: () => {
          setAiOpen(true);
          setTimeout(() => document.getElementById("ai-input")?.focus(), 260);
        },
      },
      { group: "Eylemler", label: "Sunucu ekle", icon: <Plus />, run: openNew },
    ];
    if (server) {
      all.push(
        connected
          ? {
              group: "Eylemler",
              label: `${server.name} bağlantısını kes`,
              icon: <Unplug />,
              run: () => void serversApi.disconnect(server.id),
            }
          : {
              group: "Eylemler",
              label: `${server.name} sunucusuna bağlan`,
              icon: <Plug />,
              run: () => void connectWithVerification(server.id),
            },
      );
    }
    for (const s of servers) {
      if (s.id === server?.id) continue;
      all.push({
        group: "Sunucular",
        label: s.name,
        hint: maskHost(s.host),
        icon: <Server />,
        run: () => {
          setActive(s.id);
          void connectWithVerification(s.id);
        },
      });
    }
    for (const sn of snippets) {
      all.push({
        group: "Komut parçacıkları",
        label: sn.name,
        hint: sn.command.slice(0, 40),
        icon: <SquareTerminal />,
        run: () => {
          go("terminal");
          sendToTerminal(sn.command);
        },
      });
    }
    const needle = q.trim().toLocaleLowerCase("tr");
    return needle
      ? all.filter((i) => `${i.label} ${i.hint ?? ""}`.toLocaleLowerCase("tr").includes(needle))
      : all;
  }, [q, server, servers, connected, snippets, go, toggleSidebar, toggleAi, setAiOpen, openNew, setActive]);

  const safeSel = Math.min(sel, Math.max(items.length - 1, 0));
  useEffect(() => {
    listRef.current?.querySelector(".cpr.on")?.scrollIntoView({ block: "nearest" });
  }, [safeSel, items]);

  if (!open) return null;
  const pick = (i: number) => {
    const it = items[i];
    if (!it) return;
    setOpen(false);
    it.run();
  };
  let lastGroup = "";
  return (
    <div className="cp" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="cpb" role="dialog" aria-label="Ara">
        <div className="cpi">
          <Search />
          <input
            autoFocus
            value={q}
            placeholder="Sayfa, sunucu ve eylem ara…"
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (items.length)
                  setSel((safeSel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                pick(safeSel);
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
          />
          <span className="mono rounded border border-b-2 border-ln2 bg-s3 px-1.5 text-[11px] text-t2">
            Esc
          </span>
        </div>
        <div className="cpl" ref={listRef}>
          {items.length === 0 && <div className="cpe">Sonuç bulunamadı</div>}
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? <div className="cpg">{it.group}</div> : null;
            lastGroup = it.group;
            return (
              <div key={`${it.group}:${it.label}:${i}`}>
                {header}
                <button
                  className={cn("cpr", i === safeSel && "on")}
                  onMouseMove={() => i !== safeSel && setSel(i)}
                  onClick={() => pick(i)}
                >
                  {it.icon}
                  <span className="truncate">{it.label}</span>
                  {it.hint && <span className="hint-r mono truncate">{it.hint}</span>}
                </button>
              </div>
            );
          })}
        </div>
        <div className="cpf">
          <span>↑↓ gezin</span>
          <span>↵ seç</span>
          <span>Esc kapat</span>
        </div>
      </div>
    </div>
  );
}
