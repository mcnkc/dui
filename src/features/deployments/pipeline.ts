// Mirrors the backend pipelines (src-tauri/src/deployment/mod.rs for the legacy in-place layout,
// src-tauri/src/deployment/releases.rs for the release layout) so the UI can show exactly which
// commands a deployment runs, in order. Step labels match the backend's step names.
import type { Deployment, DeploymentRelease, DeploymentRun } from "@/types";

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

export const STEP_FETCH = "Depoyu güncelle";
export const STEP_CHECKOUT = "Sürümü oluştur";
export const STEP_SHARED = "Paylaşılan dosyaları bağla";
export const STEP_ACTIVATE = "Sürümü etkinleştir";
export const STEP_PM2 = "PM2 ile yeniden yükle";
export const STEP_HEALTH = "Sağlık kontrolü";
export const STEP_PRUNE = "Eski sürümleri temizle";

/** Release directory name pattern (same rule as the backend's `is_release_name`). */
export const RELEASE_RE = /^\d{8}T\d{6}Z-[0-9a-f]{7,12}$/;

export function planSteps(d: Deployment): PlanStep[] {
  return d.layout === "releases" ? releasePlan(d) : inplacePlan(d);
}

function pm2Step(d: Deployment, cwd: string): PlanStep | null {
  if (!d.pm2Name) return null;
  const n = q(d.pm2Name);
  return {
    label: STEP_PM2,
    note: `uygulama ${cwd} üzerinden çalışır; varsa reload, yoksa start`,
    commands: [
      `cd -- ${q(cwd)} && pm2 reload ${n} --update-env && pm2 save`,
      `cd -- ${q(cwd)} && pm2 start npm --name ${n} --cwd ${q(cwd)} -- start && pm2 save`,
    ],
  };
}

function healthStep(d: Deployment, note: string): PlanStep | null {
  if (!d.healthUrl) return null;
  return {
    label: STEP_HEALTH,
    note,
    commands: [`curl -s -o /dev/null -m 10 -w '%{http_code}' ${q(d.healthUrl)}`],
  };
}

function releasePlan(d: Deployment): PlanStep[] {
  const dir = d.directory;
  const cache = q(`${dir}/repo.git`);
  const rel = `${dir}/releases/<zaman>-<commit>`;
  const qrel = q(rel);
  const b = d.branch;
  const steps: (PlanStep | null)[] = [
    {
      label: STEP_FETCH,
      note: "depo önbelleği (yalnızca bu dal)",
      commands: [
        `mkdir -p -- ${q(`${dir}/releases`)} ${q(`${dir}/shared`)}`,
        `git --git-dir ${cache} fetch --prune --no-tags origin ${q(`+refs/heads/${b}:refs/heads/${b}`)}`,
      ],
    },
    {
      label: STEP_CHECKOUT,
      note: "her dağıtımda yeni bir dizin",
      commands: [
        `git clone -q --no-checkout -- ${cache} ${qrel}`,
        `git -C ${qrel} checkout -q --detach <commit>`,
      ],
    },
    {
      label: STEP_SHARED,
      note: Object.keys(d.env).length
        ? `${Object.keys(d.env).length} değişken shared/.env dosyasına yazılır (chmod 600)`
        : "shared/ içindeki her öğe sürüme bağlanır",
      commands: [`ln -s -- ../../shared/<ad> ${qrel}/<ad>`],
    },
    d.installCmd?.trim()
      ? { label: "Bağımlılıkları kur", commands: [`cd -- ${qrel} && ${d.installCmd.trim()}`] }
      : null,
    d.buildCmd?.trim() ? { label: "Derle", commands: [`cd -- ${qrel} && ${d.buildCmd.trim()}`] } : null,
    {
      label: STEP_ACTIVATE,
      note: "atomik geçiş; derleme başarısızsa current değişmez",
      commands: [
        `ln -sfn releases/<sürüm> ${q(`${dir}/.current.tmp`)}`,
        `mv -Tf ${q(`${dir}/.current.tmp`)} ${q(`${dir}/current`)}`,
      ],
    },
    pm2Step(d, `${dir}/current`),
    healthStep(d, "5 deneme, 2xx/3xx beklenir; başarısızsa önceki sürüme otomatik dönülür"),
    {
      label: STEP_PRUNE,
      note: `en yeni ${d.keepReleases} sürüm ve etkin sürüm kalır`,
      commands: [`rm -rf -- ${q(`${dir}/releases`)}/<eski sürüm>`],
    },
  ];
  return steps.filter((s): s is PlanStep => s !== null);
}

/**
 * Default rollback target: the newest release older than the active one (the newest release
 * when nothing is active). Mirrors the backend's `previous_release`. `releases` is newest first.
 */
export function previousRelease(releases: DeploymentRelease[], active: string | null) {
  return active ? (releases.find((r) => r.name < active) ?? null) : (releases[0] ?? null);
}

/** Steps of a release-layout rollback (switch, PM2, health check). */
export function rollbackPlan(d: Deployment): PlanStep[] {
  const steps: (PlanStep | null)[] = [
    { label: STEP_ACTIVATE, commands: [`mv -Tf … ${q(`${d.directory}/current`)}`] },
    pm2Step(d, `${d.directory}/current`),
    healthStep(d, "başarısızsa önceki etkin sürüme dönülür"),
  ];
  return steps.filter((s): s is PlanStep => s !== null);
}

function inplacePlan(d: Deployment): PlanStep[] {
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
