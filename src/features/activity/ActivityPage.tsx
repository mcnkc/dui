import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, History, Trash2, User } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, EmptyState, ErrorState, Input, LoadingRows, PageHeader, Select } from "@/components/ui";
import { useServerList } from "@/hooks/useActiveServer";
import { cn } from "@/lib/cn";
import { dateTime, relativeTime } from "@/lib/format";
import { inTauri } from "@/lib/ipc";
import { activityApi } from "@/services/general";
import { confirm } from "@/stores/confirm";

const CATEGORIES: Record<string, string> = {
  connection: "Bağlantı",
  server: "Sunucu",
  security: "Güvenlik",
  files: "Dosyalar",
  command: "Komut",
  pm2: "PM2",
  service: "Servis",
  process: "Süreç",
  packages: "Paketler",
  system: "Sistem",
  firewall: "Güvenlik duvarı",
  network: "Ağ",
  deploy: "Dağıtım",
  ai: "DUI AI",
};

const STATUS_DOT: Record<string, string> = {
  ok: "",
  error: "err",
  warn: "warn",
  denied: "off",
  blocked: "err",
};

export default function ActivityPage() {
  const qc = useQueryClient();
  const { data: servers = [] } = useServerList();
  const [serverId, setServerId] = useState("");
  const [category, setCategory] = useState("");
  const [actor, setActor] = useState("");
  const [q, setQ] = useState("");
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["activity", serverId || null, category || null, "page"],
    queryFn: () => activityApi.list(serverId || null, category || null, 1000),
    enabled: inTauri,
  });
  const names = useMemo(() => Object.fromEntries(servers.map((s) => [s.id, s.name])), [servers]);
  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("tr");
    return (data ?? []).filter(
      (a) =>
        (!actor || a.actor === actor) &&
        (!needle || `${a.action} ${a.detail ?? ""}`.toLocaleLowerCase("tr").includes(needle)),
    );
  }, [data, actor, q]);

  const clear = async () => {
    if (
      !(await confirm({
        title: "Etkinlik geçmişi temizlensin mi?",
        body: "Denetim kayıtlarının tamamı kalıcı olarak silinir.",
        danger: true,
        confirmLabel: "Temizle",
      }))
    )
      return;
    await activityApi.clear();
    qc.invalidateQueries({ queryKey: ["activity"] });
  };

  return (
    <>
      <PageHeader
        title="Etkinlik Geçmişi"
        sub="Sizin ve DUI AI’nın sunucularda yaptığı tüm işlemlerin denetim kaydı."
        actions={
          <Button variant="danger" icon={<Trash2 />} onClick={clear} disabled={!data?.length}>
            Temizle
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input
          className="w-64"
          placeholder="İşlem veya ayrıntı ara…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select
          className="w-48"
          value={serverId}
          onChange={(e) => setServerId(e.target.value)}
          aria-label="Sunucu"
        >
          <option value="">Tüm sunucular</option>
          {servers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select
          className="w-44"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Kategori"
        >
          <option value="">Tüm kategoriler</option>
          {Object.entries(CATEGORIES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Select className="w-36" value={actor} onChange={(e) => setActor(e.target.value)} aria-label="Yapan">
          <option value="">Herkes</option>
          <option value="user">Kullanıcı</option>
          <option value="ai">DUI AI</option>
        </Select>
      </div>
      {isLoading ? (
        <LoadingRows />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={History}
          title="Kayıt yok"
          body="Bağlantılar, dosya işlemleri, komutlar ve AI adımları burada listelenir."
        />
      ) : (
        <div className="card !p-0 overflow-hidden">
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-8" />
                <th>İşlem</th>
                <th>Sunucu</th>
                <th>Kategori</th>
                <th>Yapan</th>
                <th className="text-right">Zaman</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <b className={cn("dot", STATUS_DOT[a.status] ?? "off")} title={a.status} />
                  </td>
                  <td className="max-w-[480px]">
                    <div className="truncate">
                      {a.action}
                      {a.detail && <span className="mono selectable text-[12px] text-t3"> · {a.detail}</span>}
                    </div>
                  </td>
                  <td className="text-t3">{a.serverId ? (names[a.serverId] ?? "silinmiş") : "—"}</td>
                  <td className="text-t3">{CATEGORIES[a.category] ?? a.category}</td>
                  <td className="text-t3">
                    <span className="flex items-center gap-1.5">
                      {a.actor === "ai" ? (
                        <Bot className="!size-3.5 text-ac" />
                      ) : (
                        <User className="!size-3.5" />
                      )}
                      {a.actor === "ai" ? "DUI AI" : "Kullanıcı"}
                    </span>
                  </td>
                  <td className="text-right text-t3" title={dateTime(a.ts)}>
                    {relativeTime(a.ts)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
