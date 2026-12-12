import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Star } from "lucide-react";
import { dotClass } from "@/components/sidebar/ServerSwitcher";
import { Button, EmptyState, IconButton, Select } from "@/components/ui";
import { useServerDialog } from "@/features/servers/serverDialog";
import { useServerList } from "@/hooks/useActiveServer";
import { cn } from "@/lib/cn";
import { maskHost, relativeTime } from "@/lib/format";
import { serversApi } from "@/services/servers";
import { useServers } from "@/stores/servers";
import type { AiMode } from "@/types";
import { Section } from "./Section";

const AUTH = { password: "Parola", key: "Anahtar", agent: "SSH ajanı" } as const;

export function ServersSection() {
  const { data: servers = [] } = useServerList();
  const statuses = useServers((s) => s.statuses);
  const { openNew, openEdit } = useServerDialog();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["servers"] });
  return (
    <Section
      title="Sunucu profilleri"
      sub="DUI AI izin kipi her sunucu için ayrı ayarlanır."
      actions={
        <Button variant="primary" icon={<Plus />} onClick={openNew}>
          Sunucu ekle
        </Button>
      }
    >
      {servers.length === 0 ? (
        <EmptyState title="Sunucu yok" className="!min-h-[160px]" />
      ) : (
        <div className="card !p-0 overflow-hidden">
          <table className="tbl">
            <thead>
              <tr>
                <th>Ad</th>
                <th>Adres</th>
                <th>Kimlik</th>
                <th>AI izin kipi</th>
                <th>Son bağlantı</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {servers.map((s) => (
                <tr key={s.id}>
                  <td>
                    <span className="flex items-center gap-2">
                      <b className={cn("dot", dotClass(statuses[s.id]))} />
                      {s.name}
                      {s.groupName && <span className="badge">{s.groupName}</span>}
                    </span>
                  </td>
                  <td className="mono text-t3">
                    {s.username}@{maskHost(s.host)}:{s.port}
                  </td>
                  <td className="text-t3">{AUTH[s.authType]}</td>
                  <td>
                    <Select
                      className="!h-7 w-44"
                      value={s.aiMode}
                      aria-label="AI izin kipi"
                      onChange={async (e) => {
                        await serversApi.setAiMode(s.id, e.target.value as AiMode);
                        refresh();
                      }}
                    >
                      <option value="ask">Her işlemden önce sor</option>
                      <option value="smart">Akıllı onay</option>
                      <option value="manual">Elle yürütme</option>
                    </Select>
                  </td>
                  <td className="text-t3">{relativeTime(s.lastConnectedAt)}</td>
                  <td className="text-right">
                    <IconButton
                      label={s.favorite ? "Favorilerden çıkar" : "Favorilere ekle"}
                      active={s.favorite}
                      onClick={async () => {
                        await serversApi.setFavorite(s.id, !s.favorite);
                        refresh();
                      }}
                    >
                      <Star />
                    </IconButton>
                    <IconButton label="Düzenle" onClick={() => openEdit(s)}>
                      <Pencil />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
