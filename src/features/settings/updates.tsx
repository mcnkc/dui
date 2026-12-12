import { useQuery } from "@tanstack/react-query";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { Download, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Switch } from "@/components/ui";
import { errorMessage, inTauri } from "@/lib/ipc";
import { appApi, settingsApi } from "@/services/general";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import { SettingRow } from "./Section";
import { useSettings } from "./useSettings";

type State =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "none" }
  | { kind: "available"; update: Update }
  | { kind: "downloading"; done: number; total: number | null }
  | { kind: "error"; message: string };

/** Updates are signed: the plugin rejects any package not signed with DUI's updater key. */
export function UpdateRows() {
  const { get, set } = useSettings();
  const [st, setSt] = useState<State>({ kind: "idle" });
  const { data: info } = useQuery({ queryKey: ["app-info"], queryFn: appApi.info, enabled: inTauri });

  const run = async () => {
    setSt({ kind: "checking" });
    try {
      const u = await check();
      setSt(u ? { kind: "available", update: u } : { kind: "none" });
    } catch (e) {
      setSt({ kind: "error", message: errorMessage(e) });
    }
  };

  const install = async (u: Update) => {
    const ok = await confirm({
      title: `DUI ${u.version} kurulsun mu?`,
      body: "Güncelleme indirilip kurulacak ve DUI yeniden başlatılacak. Açık SSH oturumları kapanır.",
      confirmLabel: "Kur ve yeniden başlat",
    });
    if (!ok) return;
    let done = 0;
    let total: number | null = null;
    try {
      await u.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? null;
        if (ev.event === "Progress") done += ev.data.chunkLength;
        setSt({ kind: "downloading", done, total });
      });
      await relaunch();
    } catch (e) {
      setSt({ kind: "error", message: errorMessage(e) });
    }
  };

  const status = (() => {
    switch (st.kind) {
      case "checking":
        return "Denetleniyor…";
      case "none":
        return "DUI güncel";
      case "available":
        return `Yeni sürüm: ${st.update.version}`;
      case "downloading":
        return st.total
          ? `İndiriliyor… %${Math.round((st.done / st.total) * 100)}`
          : `İndiriliyor… ${Math.round(st.done / 1024)} KB`;
      case "error":
        return `Denetlenemedi: ${st.message}`;
      default:
        return "";
    }
  })();

  // No macOS packages are published: macOS users build each version themselves.
  if (info?.platform === "macos")
    return (
      <SettingRow
        label="Güncellemeler"
        hint="macOS için hazır paket yayınlanmıyor. Yeni sürümü kaynak koddan derleyin: github.com/mcnkc/dui → docs/BUILD_MACOS.md"
      >
        <span className="text-[12px] text-t3">Elle</span>
      </SettingRow>
    );

  return (
    <>
      <SettingRow label="Güncellemeler" hint={status || "GitHub sürümlerinden imzalı güncellemeler"}>
        {st.kind === "available" ? (
          <Button variant="primary" icon={<Download />} onClick={() => install(st.update)}>
            Kur
          </Button>
        ) : (
          <Button
            icon={<RefreshCw />}
            loading={st.kind === "checking" || st.kind === "downloading"}
            disabled={!inTauri}
            onClick={run}
          >
            Denetle
          </Button>
        )}
      </SettingRow>
      <SettingRow label="Açılışta güncellemeleri denetle">
        <Switch
          label="Açılışta güncellemeleri denetle"
          checked={get("app.autoUpdateCheck", true)}
          onCheckedChange={(v) => set("app.autoUpdateCheck", v)}
        />
      </SettingRow>
    </>
  );
}

/** Mounted once in the shell: a quiet check shortly after start, telling the user only if there is news. */
export function StartupUpdateCheck() {
  useEffect(() => {
    if (!inTauri) return;
    const t = window.setTimeout(async () => {
      try {
        if ((await appApi.info()).platform === "macos") return;
        const s = await settingsApi.all();
        if (s["app.autoUpdateCheck"] === false) return;
        const u = await check();
        if (u) toast.info(`DUI ${u.version} hazır`, "Kurmak için Ayarlar → Hakkında → Güncellemeler.");
      } catch {
        // Offline or no release yet: stay quiet; the manual check shows the error.
      }
    }, 8000);
    return () => window.clearTimeout(t);
  }, []);
  return null;
}
