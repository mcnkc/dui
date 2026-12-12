import { useQuery } from "@tanstack/react-query";
import { Button, Switch } from "@/components/ui";
import { inTauri } from "@/lib/ipc";
import { modKey } from "@/lib/platform";
import { appApi, settingsApi } from "@/services/general";
import { confirm } from "@/stores/confirm";
import { useUi } from "@/stores/ui";
import { Section, SettingRow } from "./Section";
import { UpdateRows } from "./updates";

const SHORTCUTS: [string, string][] = [
  [`${modKey} K`, "Komut paleti / genel arama"],
  [`${modKey} S`, "Editörde kaydet"],
  [`${modKey} F`, "Editörde bul"],
  [`${modKey} Shift F`, "Terminalde ara"],
  [`${modKey} Shift C / V`, "Terminalde kopyala / yapıştır"],
  ["Esc", "Paleti / iletişim kutusunu kapat"],
];

export function PreferencesSection() {
  const ui = useUi();
  return (
    <>
      <Section title="Çalışma alanı">
        <div className="card !py-1">
          <SettingRow label="Kenar çubuğu açık">
            <Switch
              label="Kenar çubuğu"
              checked={ui.sidebarOpen}
              onCheckedChange={() => ui.toggleSidebar()}
            />
          </SettingRow>
          <SettingRow label="DUI AI paneli açık">
            <Switch label="AI paneli" checked={ui.aiOpen} onCheckedChange={(v) => ui.setAiOpen(v)} />
          </SettingRow>
          <SettingRow label="Kurulum sihirbazı" hint="Sihirbazı yeniden çalıştırır; mevcut sunucular korunur">
            <Button
              onClick={async () => {
                if (!(await confirm({ title: "Kurulum sihirbazı yeniden başlatılsın mı?" }))) return;
                await settingsApi.set("onboarding.completed", false);
                location.reload();
              }}
            >
              Yeniden çalıştır
            </Button>
          </SettingRow>
        </div>
      </Section>
      <Section title="Klavye kısayolları">
        <div className="card !py-1">
          {SHORTCUTS.map(([k, d]) => (
            <SettingRow key={k} label={d}>
              <kbd>{k}</kbd>
            </SettingRow>
          ))}
        </div>
      </Section>
    </>
  );
}

export function AboutSection() {
  const { data } = useQuery({ queryKey: ["app-info"], queryFn: appApi.info, enabled: inTauri });
  return (
    <Section title="DUI hakkında">
      <div className="card !py-1">
        <SettingRow label="Sürüm">
          <span className="mono">{data?.version ?? "—"}</span>
        </SettingRow>
        <SettingRow label="Platform">
          <span className="mono">{data?.platform ?? "—"}</span>
        </SettingRow>
        <SettingRow
          label="Veri dizini"
          hint="SQLite veritabanı (kimlik bilgileri burada değil, işletim sistemi deposunda)"
        >
          <span className="mono selectable text-[12px] text-t3">{data?.dataDir ?? "—"}</span>
        </SettingRow>
        <UpdateRows />
      </div>
    </Section>
  );
}
