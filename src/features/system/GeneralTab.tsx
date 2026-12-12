import {
  Box,
  Clock,
  Cpu,
  Globe,
  MemoryStick,
  Package,
  Pencil,
  Server,
  Timer,
  User,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { ErrorState, IconButton } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { bytes, duration } from "@/lib/format";
import { systemApi } from "@/services/system";
import { HostnameDialog, TimezoneDialog } from "./GeneralDialogs";
import { useSystemInfo } from "./shared";

function InfoCard({
  icon: Icon,
  label,
  value,
  sub,
  action,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="card hov">
      <div className="lb">
        <Icon />
        {label}
        {action && <span className="ml-auto -my-1">{action}</span>}
      </div>
      <div className="mt-2 truncate text-[15px] text-t1">{value}</div>
      {sub && <div className="dl">{sub}</div>}
    </div>
  );
}

function MemDetails() {
  const { data, isLoading, error } = useServerQuery(["meminfo"], systemApi.meminfo, { staleTime: 15_000 });
  if (isLoading) return <div className="skel mt-1 h-4 w-40" />;
  if (error || !data) return <span>bellek ayrıntıları okunamadı</span>;
  const g = (k: string) => (data[k] != null ? bytes(data[k]) : "—");
  return (
    <span className="flex flex-col">
      <span>
        kullanılabilir {g("MemAvailable")} · tampon {g("Buffers")} · önbellek {g("Cached")}
      </span>
      <span>{data.SwapTotal ? `swap boş ${g("SwapFree")} / ${g("SwapTotal")}` : "swap yok"}</span>
    </span>
  );
}

export function GeneralTab() {
  const { data: info, isLoading, error, refetch } = useSystemInfo();
  const [dlg, setDlg] = useState<"hostname" | "timezone" | null>(null);
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading || !info)
    return (
      <div className="stat-grid p-6 !mt-0">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="card">
            <div className="skel h-4 w-20" />
            <div className="skel mt-3 h-6 w-32" />
          </div>
        ))}
      </div>
    );
  return (
    <div className="p-6">
      <div
        className="stat-grid !mt-0"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}
      >
        <InfoCard
          icon={Box}
          label="Dağıtım"
          value={info.distroName || info.distroId || "Bilinmiyor"}
          sub={[info.distroId, info.distroVersion, info.distroLike && `(${info.distroLike})`]
            .filter(Boolean)
            .join(" ")}
        />
        <InfoCard
          icon={Workflow}
          label="Çekirdek"
          value={<span className="mono text-[13px]">{info.kernel}</span>}
          sub={`mimari ${info.arch}`}
        />
        <InfoCard
          icon={Cpu}
          label="İşlemci"
          value={info.cpuModel || "Bilinmiyor"}
          sub={`${info.cpuCores} çekirdek`}
        />
        <InfoCard
          icon={MemoryStick}
          label="Bellek"
          value={`${bytes(info.memTotal)} RAM`}
          sub={<MemDetails />}
        />
        <InfoCard icon={Timer} label="Çalışma süresi" value={duration(info.uptimeSecs)} />
        <InfoCard
          icon={Server}
          label="Ana makine adı"
          value={<span className="mono text-[13px]">{info.hostname}</span>}
          action={
            <IconButton label="Ana makine adını düzenle" onClick={() => setDlg("hostname")}>
              <Pencil />
            </IconButton>
          }
        />
        <InfoCard
          icon={Globe}
          label="Saat dilimi"
          value={info.timezone || "Bilinmiyor"}
          action={
            <IconButton
              label={
                info.hasSystemd
                  ? "Saat dilimini düzenle"
                  : "Saat dilimi değişikliği için systemd (timedatectl) gerekli"
              }
              onClick={() => setDlg("timezone")}
              disabled={!info.hasSystemd}
            >
              <Pencil />
            </IconButton>
          }
        />
        <InfoCard icon={Package} label="Paket yöneticisi" value={info.packageManager ?? "Algılanamadı"} />
        <InfoCard
          icon={Clock}
          label="systemd"
          value={info.hasSystemd ? "Var" : "Yok"}
          sub={info.hasSystemd ? "servis yönetimi kullanılabilir" : "servis yönetimi kullanılamaz"}
        />
        <InfoCard
          icon={User}
          label="Bağlı kullanıcı"
          value={
            <span className="flex items-center gap-2">
              <span className="mono text-[13px]">{info.username}</span>
              {info.isRoot && <span className="badge warn">root</span>}
            </span>
          }
          sub={info.isRoot ? "tam yetki" : "yetkili işlemler sudo ile çalışır"}
        />
      </div>
      {dlg === "hostname" && <HostnameDialog current={info.hostname} onClose={() => setDlg(null)} />}
      {dlg === "timezone" && <TimezoneDialog current={info.timezone} onClose={() => setDlg(null)} />}
    </div>
  );
}
