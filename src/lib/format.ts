const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function bytes(n: number | null | undefined, digits = 1): string {
  if (n == null || !isFinite(n)) return "—";
  let i = 0;
  let v = n;
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString("tr-TR", { maximumFractionDigits: i === 0 ? 0 : digits })} ${UNITS[i]}`;
}

export function rate(n: number | null | undefined): string {
  if (n == null) return "—";
  return `${bytes(n)}/s`;
}

export function percent(n: number | null | undefined, digits = 0): string {
  if (n == null || !isFinite(n)) return "—";
  return `%${n.toLocaleString("tr-TR", { maximumFractionDigits: digits })}`;
}

export function duration(secs: number | null | undefined): string {
  if (secs == null) return "—";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}g ${h}sa`;
  if (h > 0) return `${h}sa ${m}dk`;
  if (m > 0) return `${m}dk`;
  return `${Math.floor(secs)}sn`;
}

export function relativeTime(iso: string | number | null | undefined): string {
  if (iso == null) return "—";
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!isFinite(t)) return "—";
  const diff = (Date.now() - t) / 1000;
  if (diff < 45) return "Şimdi";
  if (diff < 3600) return `${Math.round(diff / 60)} dk`;
  if (diff < 86400) return `${Math.round(diff / 3600)} sa`;
  if (diff < 172800) return "Dün";
  const d = new Date(t);
  if (diff < 7 * 86400) return d.toLocaleDateString("tr-TR", { weekday: "short" });
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}

export function dateTime(v: string | number | null | undefined): string {
  if (v == null) return "—";
  const d = typeof v === "number" ? new Date(v) : new Date(v);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "medium" });
}

export function unixTime(secs: number | null | undefined): string {
  return secs == null ? "—" : dateTime(secs * 1000);
}

/** Mask an IPv4 address like the design reference: 30.**.**.101 */
export function maskHost(host: string): string {
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) return `${m[1]}.**.**.${m[4]}`;
  if (host.includes(":")) {
    const parts = host.split(":");
    return `${parts[0]}:…:${parts[parts.length - 1]}`;
  }
  const labels = host.split(".");
  if (labels.length > 2) return `${labels[0].slice(0, 2)}**.${labels.slice(-2).join(".")}`;
  return host;
}

export function plural(n: number, word: string): string {
  return `${n.toLocaleString("tr-TR")} ${word}`;
}
