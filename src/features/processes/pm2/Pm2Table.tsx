import { MoreHorizontal, Play, RefreshCw, RotateCw, Sparkles, Square, Trash2 } from "lucide-react";
import { DropdownMenu, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { bytes, duration } from "@/lib/format";
import type { Pm2App } from "@/types";
import { statusTone, type Pm2Action } from "./usePm2";

interface Props {
  apps: Pm2App[];
  selected: number | null;
  onSelect: (pmId: number) => void;
  onAction: (app: Pm2App, a: Pm2Action) => void;
  onAi: (app: Pm2App) => void;
}

export function uptimeOf(a: Pm2App): string {
  if (a.status !== "online" || a.uptimeSince == null) return "—";
  return duration(Math.max(0, (Date.now() - a.uptimeSince) / 1000));
}

export function modeOf(a: Pm2App): string {
  return a.execMode === "cluster" ? `cluster × ${a.instances ?? "?"}` : a.execMode;
}

export function Pm2Table({ apps, selected, onSelect, onAction, onAi }: Props) {
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Ad</th>
          <th>ID</th>
          <th>Durum</th>
          <th>Mod</th>
          <th className="text-right">CPU</th>
          <th className="text-right">Bellek</th>
          <th>Çalışma süresi</th>
          <th className="text-right">Yeniden başlatma</th>
          <th className="w-[1%]" aria-label="İşlemler" />
        </tr>
      </thead>
      <tbody>
        {apps.map((a) => {
          const tone = statusTone(a.status);
          const online = a.status === "online";
          return (
            <tr
              key={a.pmId}
              className={cn("cursor-pointer", selected === a.pmId && "sel")}
              onClick={() => onSelect(a.pmId)}
            >
              <td className="max-w-64 truncate font-medium">{a.name}</td>
              <td className="mono text-t3">{a.pmId}</td>
              <td>
                <span className="flex items-center gap-2">
                  <b className={cn("dot", tone.dot)} />
                  <span className={cn("badge", tone.badge)}>{tone.label}</span>
                </span>
              </td>
              <td className="mono text-t2">{modeOf(a)}</td>
              <td className="mono text-right">{online ? `%${a.cpu}` : "—"}</td>
              <td className="mono text-right">{online ? bytes(a.memory) : "—"}</td>
              <td className="mono text-t2">{uptimeOf(a)}</td>
              <td className="mono text-right">
                {a.restarts}
                {a.unstableRestarts > 0 && (
                  <span className="badge warn ml-2" title="Kararsız yeniden başlatma">
                    {a.unstableRestarts} kararsız
                  </span>
                )}
              </td>
              <td onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-end gap-0.5">
                  {online ? (
                    <IconButton label={`${a.name} yeniden başlat`} onClick={() => onAction(a, "restart")}>
                      <RotateCw />
                    </IconButton>
                  ) : (
                    <IconButton label={`${a.name} başlat`} onClick={() => onAction(a, "start")}>
                      <Play />
                    </IconButton>
                  )}
                  <DropdownMenu
                    trigger={
                      <IconButton label={`${a.name} işlemleri`}>
                        <MoreHorizontal />
                      </IconButton>
                    }
                    items={[
                      {
                        label: "Başlat",
                        icon: <Play />,
                        disabled: online,
                        onSelect: () => onAction(a, "start"),
                      },
                      { label: "Yeniden başlat", icon: <RotateCw />, onSelect: () => onAction(a, "restart") },
                      {
                        label: "Yeniden yükle",
                        icon: <RefreshCw />,
                        hint: "sıfır kesinti",
                        onSelect: () => onAction(a, "reload"),
                      },
                      {
                        label: "Durdur",
                        icon: <Square />,
                        disabled: !online,
                        onSelect: () => onAction(a, "stop"),
                      },
                      { label: "", separator: true },
                      { label: "AI ile teşhis et", icon: <Sparkles />, onSelect: () => onAi(a) },
                      { label: "", separator: true },
                      { label: "Sil", icon: <Trash2 />, danger: true, onSelect: () => onAction(a, "delete") },
                    ]}
                  />
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
