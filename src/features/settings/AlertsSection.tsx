import { Input, Select } from "@/components/ui";
import { Section, SettingRow } from "./Section";
import { useSettings } from "./useSettings";
import { DesktopSection } from "./DesktopSection";

export function AlertsSection() {
  const { get, set } = useSettings();
  const pct = (key: string, label: string) => (
    <SettingRow key={key} label={label} hint="Bu değerin üzerine çıkınca uyarı gösterilir">
      <div className="flex items-center gap-2">
        <Input
          className="mono w-20"
          type="number"
          min={10}
          max={100}
          value={get(key, 90)}
          onChange={(e) => set(key, Number(e.target.value))}
        />
        <span className="text-t3">%</span>
      </div>
    </SettingRow>
  );
  return (
    <>
      <Section title="İzleme" sub="Metrikler ajan kurulmadan SSH üzerinden /proc okunarak toplanır.">
        <div className="card !py-1">
          <SettingRow label="Örnekleme aralığı" hint="Daha kısa aralık daha fazla SSH trafiği üretir">
            <Select
              className="w-32"
              value={get("monitoring.intervalSec", 3)}
              onChange={(e) => set("monitoring.intervalSec", Number(e.target.value))}
            >
              {[2, 3, 5, 10, 30].map((n) => (
                <option key={n} value={n}>
                  {n} saniye
                </option>
              ))}
            </Select>
          </SettingRow>
        </div>
      </Section>
      <Section title="Sağlık uyarıları">
        <div className="card !py-1">
          {pct("alerts.cpu", "İşlemci kullanımı")}
          {pct("alerts.mem", "Bellek kullanımı")}
          {pct("alerts.disk", "Kök disk doluluğu")}
        </div>
      </Section>
      <DesktopSection />
    </>
  );
}
