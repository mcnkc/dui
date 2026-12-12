// Crontab parsing, validation and human-readable (Turkish) schedule descriptions.

export const DISABLED_PREFIX = "#DUI-DISABLED ";

export type CronLine =
  { kind: "entry"; schedule: string; command: string; enabled: boolean } | { kind: "other"; raw: string };

const KEYWORDS = ["@reboot", "@yearly", "@annually", "@monthly", "@weekly", "@daily", "@midnight", "@hourly"];
const FIELD_RE = /^[\d*/,A-Za-z-]+$/;
const FIVE_RE = /^(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.+)$/;

function parseEntry(s: string): { schedule: string; command: string } | null {
  if (s.startsWith("@")) {
    const m = s.match(/^(@\S+)\s+(.+)$/);
    return m && KEYWORDS.includes(m[1]) ? { schedule: m[1], command: m[2] } : null;
  }
  const m = s.match(FIVE_RE);
  if (!m || !m[1].split(/\s+/).every((f) => FIELD_RE.test(f))) return null;
  return { schedule: m[1].replace(/\s+/g, " "), command: m[2] };
}

export function parseCron(text: string): CronLine[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.map((raw) => {
    const t = raw.trim();
    if (t.startsWith(DISABLED_PREFIX.trim())) {
      const e = parseEntry(t.slice(DISABLED_PREFIX.trim().length).trim());
      if (e) return { kind: "entry", ...e, enabled: false };
    }
    if (!t || t.startsWith("#")) return { kind: "other", raw };
    const e = parseEntry(t);
    return e ? { kind: "entry", ...e, enabled: true } : { kind: "other", raw };
  });
}

export function serializeCron(lines: CronLine[]): string {
  const body = lines
    .map((l) =>
      l.kind === "other" ? l.raw : `${l.enabled ? "" : DISABLED_PREFIX}${l.schedule} ${l.command}`,
    )
    .join("\n");
  return body ? `${body}\n` : "";
}

/** Validate one schedule + command; returns an error message or null. */
export function validateEntry(schedule: string, command: string): string | null {
  const s = schedule.trim();
  if (!command.trim()) return "Komut gerekli";
  if (/[\r\n]/.test(command)) return "Komut tek satır olmalı";
  if (s.startsWith("@")) return KEYWORDS.includes(s) ? null : `Bilinmeyen anahtar sözcük: ${s}`;
  const f = s.split(/\s+/);
  if (f.length !== 5)
    return "Zamanlama 5 alan olmalı (dakika saat gün ay haftanın-günü) veya @reboot gibi bir anahtar sözcük";
  if (!f.every((x) => FIELD_RE.test(x))) return "Zamanlamada geçersiz karakter";
  return null;
}

/** Client-side check mirroring the backend: every active line needs schedule + command. */
export function validateCronText(text: string): string | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l || l.startsWith("#")) continue;
    if (!l.startsWith("@") && l.includes("=") && l.split(/\s+/).length === 1) continue;
    const fields = l.split(/\s+/);
    const ok = l.startsWith("@")
      ? fields.length >= 2 && KEYWORDS.includes(fields[0])
      : fields.length >= 6 && fields.slice(0, 5).every((x) => FIELD_RE.test(x));
    if (!ok) return `${i + 1}. satır geçersiz cron girdisi: ${l}`;
  }
  return null;
}

const DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const KEYWORD_TEXT: Record<string, string> = {
  "@reboot": "açılışta",
  "@hourly": "her saat başı",
  "@daily": "her gün 00:00",
  "@midnight": "her gün 00:00",
  "@weekly": "her Pazar 00:00",
  "@monthly": "her ayın 1'i 00:00",
  "@yearly": "her yıl 1 Ocak 00:00",
  "@annually": "her yıl 1 Ocak 00:00",
};

const isNum = (s: string) => /^\d+$/.test(s);
const pad = (s: string) => s.padStart(2, "0");

/** Turkish description for common schedules; null when no simple description applies. */
export function describeSchedule(schedule: string): string | null {
  const s = schedule.trim();
  if (s.startsWith("@")) return KEYWORD_TEXT[s] ?? null;
  const f = s.split(/\s+/);
  if (f.length !== 5) return null;
  const [mi, h, dom, mon, dow] = f;
  const step = (x: string) => x.match(/^\*\/(\d+)$/)?.[1];
  const anyDate = dom === "*" && mon === "*";
  if (anyDate && dow === "*") {
    if (mi === "*" && h === "*") return "her dakika";
    if (step(mi) && h === "*") return `her ${step(mi)} dakikada`;
    if (isNum(mi) && h === "*") return mi === "0" ? "her saat başı" : `her saat ${mi}. dakikada`;
    if (isNum(mi) && step(h)) return `her ${step(h)} saatte bir (${mi}. dakika)`;
    if (isNum(mi) && isNum(h)) return `her gün ${pad(h)}:${pad(mi)}`;
  }
  if (!isNum(mi) || !isNum(h)) return null;
  const time = `${pad(h)}:${pad(mi)}`;
  if (anyDate && isNum(dow) && Number(dow) <= 7) return `her ${DAYS[Number(dow)]} ${time}`;
  if (anyDate && dow === "1-5") return `hafta içi her gün ${time}`;
  if (anyDate && (dow === "6,0" || dow === "0,6" || dow === "6-7")) return `hafta sonu ${time}`;
  if (isNum(dom) && mon === "*" && dow === "*") return `her ayın ${dom}. günü ${time}`;
  return null;
}

export const PRESETS: { label: string; value: string }[] = [
  { label: "Her dakika", value: "* * * * *" },
  { label: "Her 5 dakikada", value: "*/5 * * * *" },
  { label: "Her 15 dakikada", value: "*/15 * * * *" },
  { label: "Her saat başı", value: "0 * * * *" },
  { label: "Her gün 03:00", value: "0 3 * * *" },
  { label: "Hafta içi 09:00", value: "0 9 * * 1-5" },
  { label: "Her Pazartesi 00:00", value: "0 0 * * 1" },
  { label: "Her ayın 1'i 00:00", value: "0 0 1 * *" },
  { label: "Açılışta (@reboot)", value: "@reboot" },
];
