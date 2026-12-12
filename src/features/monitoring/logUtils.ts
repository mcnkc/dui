import type { LogSource } from "@/types";

export type SourceKind = "journal" | "unit" | "auth" | "syslog" | "file";

export interface LogForm {
  kind: SourceKind;
  unit: string;
  path: string;
  /** "" = all priorities */
  priority: string;
  lines: number;
  grep: string;
}

export const DEFAULT_FORM: LogForm = {
  kind: "journal",
  unit: "",
  path: "/var/log/",
  priority: "",
  lines: 500,
  grep: "",
};

export const SOURCE_LABELS: Record<SourceKind, string> = {
  journal: "Sistem günlüğü (journal)",
  unit: "Servis",
  auth: "Kimlik doğrulama (auth)",
  syslog: "Syslog",
  file: "Dosya",
};

export const PRIORITY_LABELS = [
  "0 · Acil",
  "1 · Alarm",
  "2 · Kritik",
  "3 · Hata",
  "4 · Uyarı",
  "5 · Bildirim",
  "6 · Bilgi",
  "7 · Hata ayıklama",
];

export const LINE_OPTIONS = [100, 500, 2000];

/** Maximum lines kept in memory while streaming. */
export const MAX_LINES = 5000;

/** Builds the backend log source; null when the form is incomplete. */
export function toSource(f: LogForm): LogSource | null {
  const priority = f.priority === "" ? null : Number(f.priority);
  switch (f.kind) {
    case "journal":
      return { kind: "journal", unit: null, priority };
    case "unit":
      return f.unit.trim() ? { kind: "journal", unit: f.unit.trim(), priority } : null;
    case "auth":
      return { kind: "auth" };
    case "syslog":
      return { kind: "syslog" };
    case "file": {
      const p = f.path.trim();
      return p && !p.endsWith("/") ? { kind: "file", path: p } : null;
    }
  }
}

export function sourceLabel(f: LogForm): string {
  if (f.kind === "unit") return `servis ${f.unit.trim()}`;
  if (f.kind === "file") return f.path.trim();
  return SOURCE_LABELS[f.kind];
}

const ERR_RE =
  /\b(err|error|errors|fail|failed|failure|fatal|crit|critical|panic|emerg|alert|denied|segfault)\b/i;
const WARN_RE = /\b(warn|warning|warnings|deprecated|timeout|timed out)\b/i;

export type LineLevel = "err" | "warn" | null;

export function lineLevel(line: string): LineLevel {
  if (ERR_RE.test(line)) return "err";
  if (WARN_RE.test(line)) return "warn";
  return null;
}

/** Split text into lines, dropping a single trailing empty line. */
export function splitLines(text: string): string[] {
  const out = text.split(/\r?\n/);
  if (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
