import { Switch } from "@/components/ui";
import { Section, SettingRow } from "./Section";
import { useSettings } from "./useSettings";

/** Keys read by the Rust side (src-tauri/src/desktop). Both default to true. */
export const CLOSE_TO_TRAY = "app.closeToTray";
export const DESKTOP_NOTIFICATIONS = "notifications.desktop";

export function DesktopSection() {
  const { get, set } = useSettings();
  return (
    <Section
      title="Arka planda çalışma"
      sub="Sağlık uyarıları yukarıdaki eşiklerle, bağlı sunucularda dakikada bir arka planda denetlenir."
    >
      <div className="card !py-1">
        <SettingRow
          label="Kapatınca tepside çalış"
          hint="Pencere kapatılınca DUI sistem tepsisinde çalışmaya devam eder; tamamen kapatmak için tepsideki Çıkış'ı kullanın"
        >
          <Switch
            label="Kapatınca tepside çalış"
            checked={get(CLOSE_TO_TRAY, true)}
            onCheckedChange={(v) => set(CLOSE_TO_TRAY, v)}
          />
        </SettingRow>
        <SettingRow
          label="Masaüstü bildirimleri"
          hint="Pencere gizliyken veya odakta değilken bağlantı kopması, eşik aşımı, PM2 ve systemd hataları için bildirim gösterir"
        >
          <Switch
            label="Masaüstü bildirimleri"
            checked={get(DESKTOP_NOTIFICATIONS, true)}
            onCheckedChange={(v) => set(DESKTOP_NOTIFICATIONS, v)}
          />
        </SettingRow>
      </div>
    </Section>
  );
}
