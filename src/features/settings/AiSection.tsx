import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, KeyRound, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, Input, Select, Switch } from "@/components/ui";
import { errorMessage, inTauri } from "@/lib/ipc";
import { aiApi } from "@/services/ai";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import { Section, SettingRow } from "./Section";
import { useSettings } from "./useSettings";

export function AiSection() {
  const qc = useQueryClient();
  const { data: status, refetch } = useQuery({
    queryKey: ["ai-status"],
    queryFn: aiApi.status,
    enabled: inTauri,
  });
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const { get, set } = useSettings();

  const save = async () => {
    setBusy("save");
    try {
      await aiApi.setKey(key);
      setKey("");
      toast.ok("API anahtarı doğrulandı ve kaydedildi");
      await refetch();
    } catch (e) {
      toast.err("Anahtar doğrulanamadı", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const test = async () => {
    setBusy("test");
    try {
      await aiApi.test();
      toast.ok("Gemini bağlantısı çalışıyor");
    } catch (e) {
      toast.err("Gemini bağlantısı başarısız", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (
      !(await confirm({
        title: "API anahtarı silinsin mi?",
        body: "DUI AI anahtar yeniden eklenene kadar çalışmaz.",
        danger: true,
        confirmLabel: "Sil",
      }))
    )
      return;
    await aiApi.setKey("");
    await refetch();
    qc.invalidateQueries({ queryKey: ["ai-status"] });
  };

  return (
    <>
      <Section
        title="Gemini bağlantısı"
        sub="Anahtar yalnızca işletim sisteminin güvenli kimlik deposunda tutulur; günlüklere yazılmaz. Model DUI tarafından merkezi olarak yönetilir."
      >
        <div className="card">
          <div className="mb-3 flex items-center gap-2">
            {status?.configured ? <CheckCircle2 className="text-ok" /> : <KeyRound className="text-t3" />}
            <span>{status?.configured ? "Anahtar yapılandırıldı" : "Anahtar yapılandırılmadı"}</span>
            <span className="flex-1" />
            {status?.configured && (
              <>
                <Button onClick={test} loading={busy === "test"}>
                  Bağlantıyı test et
                </Button>
                <Button variant="danger" icon={<Trash2 />} onClick={remove}>
                  Kaldır
                </Button>
              </>
            )}
          </div>
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder={status?.configured ? "Yeni anahtar ile değiştir" : "Gemini API anahtarı"}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <Button variant="primary" loading={busy === "save"} disabled={!key.trim()} onClick={save}>
              Doğrula ve kaydet
            </Button>
          </div>
        </div>
      </Section>
      <Section title="Varsayılanlar">
        <div className="card !py-1">
          <SettingRow
            label="Yeni sunucular için izin kipi"
            hint="Mevcut sunucular Sunucular bölümünden ayrı ayrı değiştirilir"
          >
            <Select
              className="w-52"
              value={get("ai.defaultMode", "ask")}
              onChange={(e) => set("ai.defaultMode", e.target.value)}
            >
              <option value="ask">Her işlemden önce sor</option>
              <option value="smart">Akıllı onay</option>
              <option value="manual">Elle yürütme</option>
            </Select>
          </SettingRow>
        </div>
      </Section>
      <Section
        title="Bağımsız güvenlik incelemesi"
        sub="AI bir işlem önerdiğinde, konuşmayı ve okunan dosyaları görmeyen ayrı bir model çağrısı işlemi 0–100 arası puanlar. İnceleme yalnızca korumayı artırır: otomatik çalışacak bir işlemi onaya, şüpheli bir işlemi sunucu adıyla onaya çevirir; hiçbir işlemin onayını kaldırmaz. İnceleme yapılamazsa işlem onaya düşer."
      >
        <div className="card !py-1">
          <SettingRow
            label="İncelemeyi kullan"
            hint="Salt okunur sabit araçlar (listeleme, durum, loglar) incelenmez"
          >
            <Switch
              label="İncelemeyi kullan"
              checked={get("ai.review.enabled", true)}
              onCheckedChange={(v) => set("ai.review.enabled", v)}
            />
          </SettingRow>
          <SettingRow
            label="Onay eşiği"
            hint="Bu puanın altındaki işlemler her kipte onay ister; 30 ve altı sunucu adıyla onaylanır"
          >
            <Select
              className="w-52"
              value={get("ai.review.threshold", 70)}
              onChange={(e) => set("ai.review.threshold", Number(e.target.value))}
            >
              {[50, 60, 70, 80, 90].map((n) => (
                <option key={n} value={n}>
                  {n} puanın altı{n === 70 ? " (önerilen)" : ""}
                </option>
              ))}
            </Select>
          </SettingRow>
        </div>
      </Section>
      <Section title="Güvenlik kuralları">
        <div className="card text-[12px] leading-5 text-t2">
          <ul className="m-0 pl-4">
            <li>
              AI yalnızca DUI araç kaydındaki işlemleri isteyebilir; her istek Rust tarafında risk
              sınıflandırmasından geçer.
            </li>
            <li>Kök dizini silme, disk biçimlendirme, fork bombası gibi komutlar her kipte engellenir.</li>
            <li>
              Kritik işlemler (yeniden başlatma, özyinelemeli silme, internetten betik çalıştırma) sunucu adı
              yazılarak onaylanır.
            </li>
            <li>
              Gizli bilgi içerebilecek dosyaları (.env, SSH anahtarları) okumak onay ister; tüm AI işlemleri
              Etkinlik Geçmişi’ne kaydedilir.
            </li>
          </ul>
        </div>
      </Section>
    </>
  );
}
