import { useMemo } from "react";
import { LineChart, Spinner, timeLabel, type Series } from "@/components/ui";
import { bytes, percent } from "@/lib/format";
import type { Metrics } from "@/types";

type Row = Record<string, number | null>;

function ChartCard({
  title,
  note,
  data,
  series,
  yMax,
  formatY,
}: {
  title: string;
  note?: string;
  data: Row[];
  series: Series[];
  yMax?: number;
  formatY: (v: number) => string;
}) {
  const ready = data.length > 1;
  return (
    <div className="card">
      <div className="ch">
        <h2>{title}</h2>
        <span>{ready ? note : "örnekler toplanıyor"}</span>
      </div>
      {ready ? (
        <LineChart
          data={data}
          xKey="ts"
          series={series}
          yMax={yMax}
          formatY={formatY}
          formatX={timeLabel}
          height={160}
        />
      ) : (
        <div className="grid h-[172px] place-items-center text-t3">
          <Spinner />
        </div>
      )}
    </div>
  );
}

const SECOND = "var(--t2)";
const rate = (v: number) => `${bytes(v, 0)}/s`;
const round = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);

function legend(items: [string, number | null | undefined, (v: number) => string][]) {
  return items.map(([l, v, f]) => `${l} ${v == null ? "—" : f(v)}`).join(" · ");
}

/** Charts over the real in-memory metric history (no interpolation, gaps stay gaps). */
export function ResourceCharts({ history }: { history: Metrics[] }) {
  const rows = useMemo(
    () =>
      history.map((m) => ({
        ts: m.ts,
        cpu: round(m.cpuPercent),
        used: m.memUsed,
        cached: m.memCached,
        swap: m.swapUsed,
        rx: m.netRxBps,
        tx: m.netTxBps,
        rd: m.diskReadBps,
        wr: m.diskWriteBps,
      })),
    [history],
  );
  const last = history[history.length - 1];
  const peakCpu = rows.reduce((a, r) => Math.max(a, r.cpu ?? 0), 0);
  const hasSwap = !!last && last.swapTotal > 0;
  return (
    <div className="g2 mb-3">
      <ChartCard
        title="CPU"
        note={`şu an ${percent(last?.cpuPercent)} · en yüksek ${percent(peakCpu)}`}
        data={rows}
        series={[{ key: "cpu", label: "CPU" }]}
        yMax={100}
        formatY={(v) => `%${v}`}
      />
      <ChartCard
        title="Bellek"
        note={
          last
            ? legend([
                ["kullanılan", last.memUsed, (v) => bytes(v)],
                ["önbellek", last.memCached, (v) => bytes(v)],
              ])
            : undefined
        }
        data={rows}
        series={[
          { key: "used", label: "Kullanılan" },
          { key: "cached", label: "Önbellek", color: SECOND },
        ]}
        yMax={last?.memTotal}
        formatY={(v) => bytes(v, 0)}
      />
      {hasSwap ? (
        <ChartCard
          title="Swap"
          note={`${bytes(last.swapUsed)} / ${bytes(last.swapTotal)}`}
          data={rows}
          series={[{ key: "swap", label: "Swap" }]}
          yMax={last.swapTotal}
          formatY={(v) => bytes(v, 0)}
        />
      ) : (
        <div className="card">
          <div className="ch">
            <h2>Swap</h2>
            <span>{last ? "swap alanı yok" : "örnekler toplanıyor"}</span>
          </div>
          <div className="grid h-[172px] place-items-center text-[12px] text-t3">
            {last ? "Bu sunucuda swap yapılandırılmamış." : <Spinner />}
          </div>
        </div>
      )}
      <ChartCard
        title="Ağ"
        note={
          last
            ? legend([
                ["↓", last.netRxBps, rate],
                ["↑", last.netTxBps, rate],
              ])
            : undefined
        }
        data={rows}
        series={[
          { key: "rx", label: "Gelen" },
          { key: "tx", label: "Giden", color: SECOND },
        ]}
        formatY={rate}
      />
      <ChartCard
        title="Disk G/Ç"
        note={
          last
            ? legend([
                ["okuma", last.diskReadBps, rate],
                ["yazma", last.diskWriteBps, rate],
              ])
            : undefined
        }
        data={rows}
        series={[
          { key: "rd", label: "Okuma" },
          { key: "wr", label: "Yazma", color: SECOND },
        ]}
        formatY={rate}
      />
    </div>
  );
}
