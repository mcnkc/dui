import { pm2Api } from "@/services/pm2";
import { useAi } from "@/stores/ai";
import { useUi } from "@/stores/ui";
import type { Pm2App } from "@/types";

export function describeApp(a: Pm2App): string {
  return [
    `Ad: ${a.name} (pm_id ${a.pmId})`,
    `Durum: ${a.status}, PID: ${a.pid ?? "—"}`,
    `Mod: ${a.execMode}${a.instances != null ? `, örnek: ${a.instances}` : ""}`,
    `CPU: %${a.cpu}, bellek: ${a.memory} bayt`,
    `Yeniden başlatma: ${a.restarts} (kararsız: ${a.unstableRestarts})`,
    `Betik: ${a.script ?? "—"}`,
    `Çalışma dizini: ${a.cwd ?? "—"}`,
    `Yorumlayıcı: ${a.interpreter ?? "—"}, Node: ${a.nodeVersion ?? "—"}`,
    `İzleme (watch): ${a.watch ? "açık" : "kapalı"}`,
    `Günlükler: out=${a.outLog ?? "—"} err=${a.errLog ?? "—"}`,
  ].join("\n");
}

/** Attach app details + the last 100 stderr lines and open the AI panel. */
export async function diagnoseWithAi(serverId: string, app: Pm2App) {
  let errLog: string;
  try {
    errLog = (await pm2Api.logs(serverId, app.name, 100, "err")).trim() || "(err günlüğü boş)";
  } catch (e) {
    errLog = `(err günlüğü okunamadı: ${e instanceof Error ? e.message : String(e)})`;
  }
  useAi.getState().setAttachment({
    label: `PM2 · ${app.name} teşhisi`,
    source: { kind: "page", page: "processes" },
    content: `PM2 uygulaması\n${describeApp(app)}\n\nSon 100 err günlüğü satırı:\n${errLog}`,
  });
  useUi.getState().setAiOpen(true);
}
