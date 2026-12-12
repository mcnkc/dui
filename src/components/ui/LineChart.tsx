import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface Series {
  key: string;
  label: string;
  color?: string;
}

interface Props {
  data: Record<string, number | null>[];
  series: Series[];
  xKey: string;
  height?: number;
  yMax?: number;
  formatY?: (v: number) => string;
  formatX?: (v: number) => string;
}

const axis = { fontFamily: "var(--mono)", fontSize: 11, fill: "var(--t3)" };

/** Line chart styled after the reference SVG chart (accent line, faint grid, mono axis). */
export function LineChart({ data, series, xKey, height = 180, yMax, formatY, formatX }: Props) {
  return (
    <div style={{ height }} className="mt-3">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color ?? "var(--ac)"} stopOpacity={0.14} />
                <stop offset="100%" stopColor={s.color ?? "var(--ac)"} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--ln)" />
          <XAxis
            dataKey={xKey}
            tick={axis}
            tickLine={false}
            axisLine={false}
            tickFormatter={formatX}
            minTickGap={48}
          />
          <YAxis
            tick={axis}
            tickLine={false}
            axisLine={false}
            width={44}
            domain={[0, yMax ?? "auto"]}
            tickFormatter={formatY}
          />
          <Tooltip
            isAnimationActive={false}
            contentStyle={{
              background: "var(--s2)",
              border: "1px solid var(--ln2)",
              borderRadius: 8,
              fontSize: 12,
            }}
            labelStyle={{ color: "var(--t3)" }}
            labelFormatter={(v) => (formatX ? formatX(Number(v)) : String(v))}
            formatter={(v, name) => [formatY ? formatY(Number(v)) : String(v), name]}
          />
          {series.map((s) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color ?? "var(--ac)"}
              strokeWidth={1.5}
              fill={`url(#g-${s.key})`}
              isAnimationActive={false}
              dot={false}
              connectNulls
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export const timeLabel = (ms: number) =>
  new Date(ms).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
