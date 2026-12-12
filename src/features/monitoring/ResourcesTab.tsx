import { useMemo, useState } from "react";
import { useActiveServer } from "@/hooks/useActiveServer";
import { cn } from "@/lib/cn";
import { duration } from "@/lib/format";
import { DiskList, useDisks } from "./DiskList";
import { HealthAlerts, useHealthAlerts } from "./HealthAlerts";
import { useServerMetrics } from "./MetricsPoller";
import { ResourceCharts } from "./ResourceCharts";
import { SummaryCards } from "./SummaryCards";
import { TopProcesses } from "./TopProcesses";

const RANGES = [5, 15, 30];

function RangeSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div
      className="flex gap-0.5 rounded-lg border border-ln bg-s1 p-0.5"
      role="group"
      aria-label="Zaman aralığı"
    >
      {RANGES.map((m) => (
        <button
          key={m}
          aria-pressed={value === m}
          onClick={() => onChange(m)}
          className={cn(
            "h-6 rounded-md px-2.5 text-[12px] text-t3 transition-colors hover:text-t1",
            value === m && "bg-s3 text-t1",
          )}
        >
          {m} dk
        </button>
      ))}
    </div>
  );
}

export function ResourcesTab() {
  const { serverId } = useActiveServer();
  const { history, latest } = useServerMetrics();
  const [range, setRange] = useState(15);
  const { data: diskData } = useDisks();
  const disks = useMemo(() => diskData?.[0] ?? [], [diskData]);
  const { alerts, thresholds } = useHealthAlerts(serverId, latest, disks);

  const windowed = useMemo(() => {
    if (!latest) return [];
    const from = latest.ts - range * 60_000;
    return history.filter((m) => m.ts >= from);
  }, [history, latest, range]);

  const span = windowed.length > 1 ? (windowed[windowed.length - 1].ts - windowed[0].ts) / 1000 : 0;

  return (
    <div className="p-6">
      <div className="mb-4 flex items-center gap-3">
        <div className="min-w-0 flex-1 text-[12px] text-t3">
          {history.length < 2
            ? "örnekler toplanıyor"
            : `${windowed.length} örnek · son ${duration(span)} · bellekte tutulan geçmiş (en fazla ~30 dk)`}
        </div>
        <RangeSelect value={range} onChange={setRange} />
      </div>
      <SummaryCards latest={latest} />
      <ResourceCharts history={windowed} />
      <div className="g2 mb-3">
        <HealthAlerts alerts={alerts} thresholds={thresholds} ready={!!latest} />
        <DiskList />
      </div>
      <TopProcesses />
    </div>
  );
}
