import { Activity, Clock, HardDrive, Thermometer, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Meter } from "@/components/ui";
import { bytes, duration } from "@/lib/format";
import type { Metrics } from "@/types";

const num = (v: number, d = 2) =>
  v.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });

function Card({
  icon: Icon,
  label,
  children,
  sub,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="card hov">
      <div className="lb">
        <Icon />
        {label}
      </div>
      {children}
      {sub && <div className="dl">{sub}</div>}
    </div>
  );
}

export function SummaryCards({ latest }: { latest?: Metrics }) {
  if (!latest) {
    return (
      <div className="stat-grid mt-0">
        {["Yük ortalaması", "Çalışma süresi", "Sıcaklık", "Disk /"].map((l) => (
          <div key={l} className="card">
            <div className="lb">{l}</div>
            <div className="skel mt-3 h-7 w-24" />
          </div>
        ))}
      </div>
    );
  }
  const [l1, l5, l15] = latest.load;
  const perCore = latest.cores ? l1 / latest.cores : null;
  const diskPct = latest.diskTotal ? (latest.diskUsed / latest.diskTotal) * 100 : null;
  return (
    <div className="stat-grid mt-0">
      <Card
        icon={Activity}
        label="Yük ortalaması"
        sub={`1 · 5 · 15 dk${perCore == null ? "" : ` · çekirdek başına ${num(perCore)}`}`}
      >
        <div className="big">
          {num(l1)}
          <small>
            {" "}
            {num(l5)} · {num(l15)}
          </small>
        </div>
      </Card>
      <Card icon={Clock} label="Çalışma süresi" sub={`${latest.cores} çekirdek`}>
        <div className="big">{duration(latest.uptimeSecs)}</div>
      </Card>
      <Card
        icon={Thermometer}
        label="Sıcaklık"
        sub={latest.temperatureC == null ? "sıcaklık okunamıyor" : "en sıcak bölge"}
      >
        <div className="big">
          {latest.temperatureC == null ? (
            <small>sensör yok</small>
          ) : (
            <>
              {num(latest.temperatureC, 0)}
              <small> °C</small>
            </>
          )}
        </div>
      </Card>
      <Card icon={HardDrive} label="Disk /" sub={`${bytes(latest.diskUsed)} / ${bytes(latest.diskTotal)}`}>
        <div className="big">
          {diskPct == null ? "—" : num(diskPct, 0)}
          <small> %</small>
        </div>
        <div className="mt-2">
          <Meter value={diskPct} />
        </div>
      </Card>
    </div>
  );
}
