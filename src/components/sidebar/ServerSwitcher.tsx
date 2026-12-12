import * as M from "@radix-ui/react-dropdown-menu";
import { ChevronsUpDown, Pencil, Plug, PlugZap, Plus, Server, Star, Unplug } from "lucide-react";
import { useServerDialog } from "@/features/servers/serverDialog";
import { useConnect } from "@/features/servers/useConnect";
import { useActiveServer } from "@/hooks/useActiveServer";
import { cn } from "@/lib/cn";
import { maskHost } from "@/lib/format";
import { serversApi } from "@/services/servers";
import { useServers } from "@/stores/servers";
import { toast } from "@/stores/toast";
import type { ConnStatus, ServerProfile } from "@/types";

const STATE_LABEL: Record<string, string> = {
  connected: "Bağlı",
  connecting: "Bağlanıyor",
  reconnecting: "Yeniden bağlanıyor",
  disconnected: "Bağlı değil",
  error: "Hata",
};

export function dotClass(st?: ConnStatus) {
  switch (st?.state) {
    case "connected":
      return "";
    case "connecting":
    case "reconnecting":
      return "warn";
    case "error":
      return "err";
    default:
      return "off";
  }
}

function groupServers(list: ServerProfile[]): [string, ServerProfile[]][] {
  const fav = list.filter((s) => s.favorite);
  const groups = new Map<string, ServerProfile[]>();
  for (const s of list.filter((x) => !x.favorite)) {
    const g = s.groupName || "Sunucular";
    groups.set(g, [...(groups.get(g) ?? []), s]);
  }
  return [...(fav.length ? [["Favoriler", fav] as [string, ServerProfile[]]] : []), ...groups.entries()];
}

export function ServerSwitcher() {
  const { server, servers, status } = useActiveServer();
  const statuses = useServers((s) => s.statuses);
  const setActive = useServers((s) => s.setActive);
  const { openNew, openEdit } = useServerDialog();
  const connect = useConnect();
  const connected = status?.state === "connected";
  const tip = server ? `${server.name} · ${maskHost(server.host)}` : "Sunucu ekle";

  const select = async (s: ServerProfile) => {
    setActive(s.id);
    if (statuses[s.id]?.state !== "connected") await connect(s.id);
  };

  return (
    <M.Root modal={false}>
      <M.Trigger asChild>
        <div className="srv cursor-pointer" role="button" tabIndex={0} data-tip={tip} aria-label="Sunucu seç">
          <span className="st">
            <Server />
            <b className={cn("dot", dotClass(status))} />
          </span>
          <span className="tx sm">
            <span className="sr">
              <span className="sn">{server?.name ?? "Sunucu yok"}</span>
              <span>{server ? (STATE_LABEL[status?.state ?? "disconnected"] ?? "") : ""}</span>
            </span>
            <span className="sr">
              <span className="mono">{server ? maskHost(server.host) : "Eklemek için tıklayın"}</span>
              <span className="mono">
                {connected && status?.latencyMs != null ? `${status.latencyMs} ms` : ""}
              </span>
            </span>
          </span>
          <ChevronsUpDown className="tx" />
        </div>
      </M.Trigger>
      <M.Portal>
        <M.Content className="menu w-[280px]" align="start" sideOffset={6}>
          {groupServers(servers).map(([group, list]) => (
            <M.Group key={group}>
              <M.Label className="cpg !px-2.5 !pt-2">{group}</M.Label>
              {list.map((s) => (
                <M.Item
                  key={s.id}
                  className={cn("menu-item", s.id === server?.id && "!bg-s3 !text-t1")}
                  onSelect={() => select(s)}
                >
                  <b className={cn("dot", dotClass(statuses[s.id]))} />
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  {s.favorite && <Star className="!size-3 text-t3" />}
                  <span className="mono text-[11px] text-t3">{maskHost(s.host)}</span>
                </M.Item>
              ))}
            </M.Group>
          ))}
          {servers.length > 0 && <M.Separator className="menu-sep" />}
          {server && (
            <>
              {connected ? (
                <M.Item
                  className="menu-item"
                  onSelect={() => serversApi.disconnect(server.id).catch((e) => toast.err("Hata", String(e)))}
                >
                  <Unplug /> Bağlantıyı kes
                </M.Item>
              ) : (
                <M.Item className="menu-item" onSelect={() => connect(server.id)}>
                  {status?.state === "connecting" ? <PlugZap /> : <Plug />} Bağlan
                </M.Item>
              )}
              <M.Item className="menu-item" onSelect={() => openEdit(server)}>
                <Pencil /> Sunucuyu düzenle
              </M.Item>
            </>
          )}
          <M.Item className="menu-item" onSelect={openNew}>
            <Plus /> Sunucu ekle
          </M.Item>
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}
