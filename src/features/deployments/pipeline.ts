// Mirrors the backend pipeline (src-tauri/src/deployment/mod.rs) so the UI can show exactly
// which commands a deployment runs, in order. Step labels match the backend's step names.
import type { Deployment, DeploymentRun } from "@/types";

export interface PlanStep {
  label: string;
  commands: string[];
  note?: string;
}

const q = (s: string) => (/^[A-Za-z0-9_./:@=+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
const parent = (dir: string) => dir.replace(/\/+$/, "").replace(/\/[^/]*$/, "") || "/";

export const STEP_CLONE = "Depoyu klonla";
export const STEP_PULL = "Değişiklikleri çek";
export const STEP_ROLLBACK = "Önceki sürüme dön";

export function planSteps(d: Deployment): PlanStep[] {
  const dir = d.directory.replace(/\/+$/, "") || "/";
  const qd = q(dir);
  const b = q(d.branch);
  const steps: PlanStep[] = [
    {
      label: STEP_CLONE,
      note: "yalnızca dizinde depo yoksa",
      commands: [`mkdir -p ${q(parent(dir))} && git clone --branch ${b} -- ${q(d.repoUrl.trim())} ${qd}`],
    },
    {
      label: STEP_PULL,
      note: "depo zaten varsa",
      commands: [
        `cd ${qd} && git fetch --prune origin && git checkout ${b} && git pull --ff-only origin ${b}`,
      ],
    },
  ];
  const envCount = Object.keys(d.env).length;
  if (envCount)
    steps.push({
      label: "Ortam değişkenlerini yaz",
      note: `${envCount} değişken, değerler gizli`,
      commands: [`SFTP ile ${dir}/.env yazılır`, `chmod 600 ${q(`${dir}/.env`)}`],
    });
  if (d.installCmd?.trim())
    steps.push({ label: "Bağımlılıkları kur", commands: [`cd ${qd} && ${d.installCmd.trim()}`] });
  if (d.buildCmd?.trim()) steps.push({ label: "Derle", commands: [`cd ${qd} && ${d.buildCmd.trim()}`] });
  if (d.pm2Name) {
    const n = q(d.pm2Name);
    steps.push({
      label: "PM2 ile yeniden yükle",
      note: "uygulama varsa reload, yoksa start",
      commands: [
        `cd ${qd} && pm2 reload ${n} --update-env`,
        `cd ${qd} && pm2 start npm --name ${n} -- start`,
        "pm2 save",
      ],
    });
  }
  if (d.healthUrl)
    steps.push({
      label: "Sağlık kontrolü",
      note: "5 deneme, 2xx/3xx beklenir",
      commands: [`curl -s -o /dev/null -m 10 -w '%{http_code}' ${q(d.healthUrl)}`],
    });
  return steps;
}

export function shortHash(h: string | null | undefined) {
  return h ? h.slice(0, 7) : "—";
}

export const RUN_STATUS: Record<string, { label: string; cls: string }> = {
  success: { label: "başarılı", cls: "ok" },
  failed: { label: "başarısız", cls: "err" },
  cancelled: { label: "iptal edildi", cls: "warn" },
  running: { label: "çalışıyor", cls: "ac" },
  interrupted: { label: "yarıda kaldı", cls: "warn" },
};

export function runDuration(r: Pick<DeploymentRun, "startedAt" | "finishedAt">): number | null {
  if (!r.finishedAt) return null;
  const ms = Date.parse(r.finishedAt) - Date.parse(r.startedAt);
  return isFinite(ms) ? Math.max(0, ms / 1000) : null;
}

/** Last part of a log for AI analysis. */
export function logTail(log: string, maxLines = 200, maxChars = 12_000) {
  const t = log.split("\n").slice(-maxLines).join("\n");
  return t.length > maxChars ? t.slice(-maxChars) : t;
}
