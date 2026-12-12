import {
  CircleSlash,
  MoreHorizontal,
  Play,
  Power,
  PowerOff,
  RefreshCw,
  RotateCw,
  Search,
  Square,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  DropdownMenu,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingRows,
  type MenuEntry,
} from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { systemApi } from "@/services/system";
import { confirm } from "@/stores/confirm";
import type { Service } from "@/types";
import { ServicePanel } from "./ServicePanel";
import { Segmented, TableWrap, useAction, useInvalidate, useSystemInfo } from "./shared";

type Filter = "all" | "running" | "failed" | "disabled";
type Action = "start" | "stop" | "restart" | "reload" | "enable" | "disable";

const ACTION_LABEL: Record<Action, string> = {
  start: "Başlat",
  stop: "Durdur",
  restart: "Yeniden başlat",
  reload: "Yeniden yükle",
  enable: "Etkinleştir",
  disable: "Devre dışı bırak",
};
const CONFIRM: Partial<Record<Action, string>> = {
  stop: "Servis durdurulacak; ona bağlı uygulamalar çalışmayı bırakabilir.",
  restart: "Servis yeniden başlatılacak; kısa bir kesinti olabilir.",
  disable: "Servis açılışta otomatik başlamayacak.",
};

const short = (n: string) => n.replace(/\.service$/, "");
const isSsh = (n: string) => ["ssh", "sshd"].includes(short(n));

function dotClass(s: Service) {
  if (s.active === "failed") return "err";
  if (s.sub === "running") return "";
  if (s.active === "activating" || s.active === "reloading") return "warn";
  return "off";
}

export function ServicesTab() {
  const info = useSystemInfo();
  if (info.isLoading) return <LoadingRows />;
  if (info.error) return <ErrorState error={info.error} onRetry={() => info.refetch()} />;
  if (!info.data?.hasSystemd)
    return (
      <EmptyState
        icon={CircleSlash}
        title="systemd bulunamadı"
        body="Bu sunucu systemd kullanmıyor; servis yönetimi şu an yalnızca systemd için destekleniyor."
      />
    );
  return <Services />;
}

function Services() {
  const { data, isLoading, error, refetch, isFetching } = useServerQuery(["services"], systemApi.services, {
    refetchInterval: 30_000,
  });
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const { busy, run } = useAction();
  const invalidate = useInvalidate();

  const counts = useMemo(() => {
    const d = data ?? [];
    return {
      all: d.length,
      running: d.filter((s) => s.sub === "running").length,
      failed: d.filter((s) => s.active === "failed").length,
      disabled: d.filter((s) => s.enabled === "disabled").length,
    };
  }, [data]);
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (data ?? []).filter((s) => {
      if (filter === "running" && s.sub !== "running") return false;
      if (filter === "failed" && s.active !== "failed") return false;
      if (filter === "disabled" && s.enabled !== "disabled") return false;
      return !n || s.name.toLowerCase().includes(n) || s.description.toLowerCase().includes(n);
    });
  }, [data, filter, q]);

  const act = async (s: Service, action: Action) => {
    const body = CONFIRM[action];
    if (body) {
      const ok = await confirm({
        title: `${short(s.name)}: ${ACTION_LABEL[action].toLowerCase()}?`,
        body,
        danger: action !== "restart",
        confirmLabel: ACTION_LABEL[action],
      });
      if (!ok) return;
    }
    await run(
      `${s.name}:${action}`,
      `${ACTION_LABEL[action]} başarısız`,
      (id) => systemApi.serviceAction(id, s.name, action),
      `${short(s.name)}: ${ACTION_LABEL[action].toLowerCase()} tamam`,
    );
    invalidate("services");
    invalidate("service", s.name);
  };

  const menu = (s: Service): MenuEntry[] => {
    const running = s.active === "active";
    const ssh = isSsh(s.name);
    return [
      { label: "Başlat", icon: <Play />, disabled: running, onSelect: () => act(s, "start") },
      { label: "Yeniden başlat", icon: <RotateCw />, onSelect: () => act(s, "restart") },
      { label: "Yeniden yükle", icon: <RefreshCw />, disabled: !running, onSelect: () => act(s, "reload") },
      {
        label: "Durdur",
        icon: <Square />,
        danger: true,
        disabled: !running || ssh,
        hint: ssh ? "SSH korumalı" : undefined,
        onSelect: () => act(s, "stop"),
      },
      { label: "", separator: true },
      {
        label: "Etkinleştir",
        icon: <Power />,
        disabled: s.enabled === "enabled",
        onSelect: () => act(s, "enable"),
      },
      {
        label: "Devre dışı bırak",
        icon: <PowerOff />,
        danger: true,
        disabled: s.enabled !== "enabled" || ssh,
        onSelect: () => act(s, "disable"),
      },
    ];
  };

  return (
    <>
      <div className="toolbar">
        <Segmented
          label="Servis filtresi"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: "Tümü", count: counts.all },
            { id: "running", label: "Çalışan", count: counts.running },
            { id: "failed", label: "Başarısız", count: counts.failed },
            { id: "disabled", label: "Devre dışı", count: counts.disabled },
          ]}
        />
        <div className="relative ml-auto w-64">
          <Search className="pointer-events-none absolute top-2 left-2.5 text-t3" />
          <Input
            className="pl-8"
            placeholder="Servis ara"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Servis ara"
          />
        </div>
        <IconButton label="Yenile" onClick={() => refetch()}>
          <RefreshCw className={cn(isFetching && "spin")} />
        </IconButton>
      </div>
      <div className="flex min-h-0 flex-1">
        <TableWrap>
          {isLoading && <LoadingRows rows={10} />}
          {error && <ErrorState error={error} onRetry={() => refetch()} />}
          {data && list.length === 0 && (
            <EmptyState title="Eşleşen servis yok" body="Filtreyi veya aramayı değiştirin." />
          )}
          {list.length > 0 && (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Servis</th>
                  <th>Açıklama</th>
                  <th>Durum</th>
                  <th>Açılışta</th>
                  <th className="w-10" aria-label="İşlemler" />
                </tr>
              </thead>
              <tbody>
                {list.map((s) => (
                  <tr
                    key={s.name}
                    className={cn("cursor-pointer", selected === s.name && "sel")}
                    onClick={() => setSelected(s.name)}
                  >
                    <td className="mono max-w-[240px] truncate">{short(s.name)}</td>
                    <td className="max-w-[320px] truncate text-t3">{s.description}</td>
                    <td>
                      <span className="flex items-center gap-2">
                        <b className={cn("dot", dotClass(s))} />
                        <span className={cn(s.active === "failed" ? "text-err" : "text-t2")}>{s.active}</span>
                        <span className="text-t3">{s.sub}</span>
                      </span>
                    </td>
                    <td>
                      {s.enabled ? (
                        <span className={cn("badge", s.enabled === "enabled" && "ok")}>{s.enabled}</span>
                      ) : (
                        <span className="text-t3">—</span>
                      )}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu
                        items={menu(s)}
                        trigger={
                          <IconButton
                            label={`${short(s.name)} işlemleri`}
                            disabled={busy?.startsWith(`${s.name}:`)}
                          >
                            {busy?.startsWith(`${s.name}:`) ? (
                              <RefreshCw className="spin" />
                            ) : (
                              <MoreHorizontal />
                            )}
                          </IconButton>
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </TableWrap>
        {selected && <ServicePanel key={selected} name={selected} onClose={() => setSelected(null)} />}
      </div>
    </>
  );
}
