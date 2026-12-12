import {
  CheckCircle2,
  CircleDashed,
  FolderInput,
  FolderTree,
  KeyRound,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
} from "lucide-react";
import { useState } from "react";
import { Button, Input, Select, Switch } from "@/components/ui";
import {
  ImportList,
  ServerFields,
  applyImport,
  loadSshConfig,
  testServer,
} from "@/features/servers/ServerFormDialog";
import { connectWithVerification } from "@/features/servers/useConnect";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { aiApi } from "@/services/ai";
import { serversApi } from "@/services/servers";
import { toast } from "@/stores/toast";
import type { AiMode, ImportedHost } from "@/types";
import type { WizardState } from "./OnboardingWizard";

type StepProps = { st: WizardState; update: (p: Partial<WizardState>) => void };

export interface WorkspacePrefs {
  sidebarOpen: boolean;
  aiOpen: boolean;
  intervalSec: number;
}

export function WelcomeStep() {
  const feats = [
    [FolderTree, "Dosyalar ve kod", "SFTP dosya yöneticisi ve uzak Monaco editörü"],
    [SquareTerminal, "Terminal ve süreçler", "Gerçek SSH terminali, PM2 ve systemd yönetimi"],
    [Sparkles, "DUI AI", "Doğal dille görev ver; değişiklikler izninle çalışır"],
  ] as const;
  return (
    <>
      <h1 className="title">DUI’ye hoş geldiniz</h1>
      <p className="sub mb-5">
        Linux sunucularınızı tek, sade bir masaüstü uygulamasından yönetin. Birkaç adımda hazırız.
      </p>
      {feats.map(([Icon, t, d]) => (
        <div key={t} className="row !h-auto !py-2">
          <span className="grid size-8 place-items-center rounded-lg border border-ln bg-s2 text-t2">
            <Icon />
          </span>
          <div>
            <div>{t}</div>
            <div className="text-[12px] text-t3">{d}</div>
          </div>
        </div>
      ))}
    </>
  );
}

export function ServerStep({ st, update }: StepProps) {
  const [testing, setTesting] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [imports, setImports] = useState<ImportedHost[] | null>(null);
  const test = async () => {
    setTesting(true);
    try {
      setLatency(await testServer(st.server, st.saved?.id));
    } catch (e) {
      setLatency(null);
      toast.err("Bağlantı testi başarısız", errorMessage(e));
    } finally {
      setTesting(false);
    }
  };
  const save = async () => {
    setSaving(true);
    try {
      const saved = st.saved
        ? await serversApi.update(st.saved.id, st.server)
        : await serversApi.create(st.server);
      update({ saved });
      toast.ok("Sunucu kaydedildi", saved.name);
    } catch (e) {
      toast.err("Kaydedilemedi", errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <h1 className="title">İlk sunucunuzu ekleyin</h1>
      <p className="sub mb-3">
        Parola veya özel anahtar kullanabilirsiniz. Ana makine parmak izi ilk bağlantıda size gösterilir.
      </p>
      {!st.saved && (
        <div className="mb-4">
          <Button icon={<FolderInput />} onClick={async () => setImports(await loadSshConfig())}>
            SSH config'den al
          </Button>
        </div>
      )}
      {imports && (
        <ImportList
          hosts={imports}
          onPick={(h) => {
            update({ server: applyImport(st.server, h) });
            setLatency(null);
            setImports(null);
          }}
        />
      )}
      <ServerFields
        value={st.server}
        onChange={(server) => {
          update({ server });
          setLatency(null);
        }}
        editing={st.saved}
      />
      <div className="btns">
        <Button
          onClick={test}
          loading={testing}
          icon={latency != null ? <CheckCircle2 className="text-ok" /> : undefined}
        >
          {latency != null ? `Bağlantı başarılı · ${latency} ms` : "Bağlantıyı test et"}
        </Button>
        <Button
          variant="primary"
          onClick={save}
          loading={saving}
          disabled={!st.server.name || !st.server.host}
        >
          {st.saved ? "Güncelle" : "Kaydet"}
        </Button>
      </div>
    </>
  );
}

export function AiKeyStep({ st, update }: StepProps) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      update({ aiModel: await aiApi.setKey(key) });
      setKey("");
      toast.ok("Gemini bağlantısı doğrulandı");
    } catch (e) {
      toast.err("Anahtar doğrulanamadı", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h1 className="title">DUI AI’yı bağlayın</h1>
      <p className="sub mb-5">
        DUI AI, Google Gemini API ile çalışır. Anahtarınızı Google AI Studio’dan alabilirsiniz; işletim
        sisteminizin güvenli kimlik deposunda saklanır. Model DUI tarafından yönetilir.
      </p>
      <div className="flex gap-2">
        <Input
          type="password"
          placeholder="Gemini API anahtarı"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <Button variant="primary" icon={<KeyRound />} loading={busy} disabled={!key.trim()} onClick={save}>
          Doğrula ve kaydet
        </Button>
      </div>
      {st.aiModel && (
        <div className="res !text-ok mt-3 flex items-center gap-2">
          <CheckCircle2 className="!size-4" /> Bağlandı
        </div>
      )}
    </>
  );
}

const MODES: { id: AiMode; title: string; body: string }[] = [
  {
    id: "ask",
    title: "Her işlemden önce sor",
    body: "Salt okunur incelemeler otomatik; dosya yazma, komut ve servis işlemleri tek tek onay ister.",
  },
  {
    id: "smart",
    title: "Akıllı onay",
    body: "Salt okunur ve düşük riskli işlemler (ör. klasör oluşturma) otomatik; orta ve üstü onay ister.",
  },
  { id: "manual", title: "Elle yürütme", body: "AI yalnızca plan yapar; her adımı siz başlatırsınız." },
];

export function PermissionStep({ st, update }: StepProps) {
  const choose = async (mode: AiMode) => {
    update({ mode });
    if (st.saved) await serversApi.setAiMode(st.saved.id, mode).catch(() => undefined);
  };
  return (
    <>
      <h1 className="title">AI izin tercihi</h1>
      <p className="sub mb-5">
        Her sunucu için ayrıca değiştirilebilir. Kritik işlemler her kipte açık onay ister; tehlikeli komutlar
        her zaman engellenir.
      </p>
      <div className="flex flex-col gap-2">
        {MODES.map((m) => (
          <button
            key={m.id}
            className={cn("card hov !p-4 text-left", st.mode === m.id && "!border-ac")}
            onClick={() => choose(m.id)}
            aria-pressed={st.mode === m.id}
          >
            <div className="flex items-center gap-2 font-medium">
              <ShieldCheck className={st.mode === m.id ? "text-ac" : "text-t3"} />
              {m.title}
            </div>
            <div className="mt-1 text-[12px] text-t3">{m.body}</div>
          </button>
        ))}
      </div>
    </>
  );
}

export function WorkspaceStep({ st, update }: StepProps) {
  const set = (p: Partial<WorkspacePrefs>) => update({ prefs: { ...st.prefs, ...p } });
  const rows = [
    ["Kenar çubuğu açık başlasın", st.prefs.sidebarOpen, (v: boolean) => set({ sidebarOpen: v })],
    ["DUI AI paneli açık başlasın", st.prefs.aiOpen, (v: boolean) => set({ aiOpen: v })],
  ] as const;
  return (
    <>
      <h1 className="title">Çalışma alanı</h1>
      <p className="sub mb-5">Bu tercihler daha sonra Ayarlar’dan değiştirilebilir.</p>
      {rows.map(([label, value, onChange]) => (
        <div key={label} className="row">
          <span>{label}</span>
          <span className="ml-auto">
            <Switch label={label} checked={value} onCheckedChange={onChange} />
          </span>
        </div>
      ))}
      <div className="row">
        <span>İzleme örnekleme aralığı</span>
        <span className="ml-auto w-32">
          <Select value={st.prefs.intervalSec} onChange={(e) => set({ intervalSec: Number(e.target.value) })}>
            {[2, 3, 5, 10].map((n) => (
              <option key={n} value={n}>
                {n} saniye
              </option>
            ))}
          </Select>
        </span>
      </div>
    </>
  );
}

export function CompleteStep({ st }: { st: WizardState }) {
  const [state, setState] = useState<"idle" | "busy" | "ok" | "fail">("idle");
  const connect = async () => {
    if (!st.saved) return;
    setState("busy");
    setState((await connectWithVerification(st.saved.id)) ? "ok" : "fail");
  };
  const items = [
    [
      "Sunucu",
      st.saved
        ? `${st.saved.name} (${st.saved.username}@${st.saved.host})`
        : "Eklenmedi — daha sonra ekleyebilirsiniz",
    ],
    ["DUI AI", st.aiModel ? "Gemini bağlı" : "Yapılandırılmadı"],
    ["İzin kipi", MODES.find((m) => m.id === st.mode)?.title ?? st.mode],
  ];
  return (
    <>
      <h1 className="title">Her şey hazır</h1>
      <p className="sub mb-5">Özet ve bağlantı doğrulaması.</p>
      {items.map(([k, v]) => (
        <div key={k} className="row">
          <span className="text-t3">{k}</span>
          <span className="t !text-t1">{v}</span>
        </div>
      ))}
      {st.saved && (
        <div className="mt-4 flex items-center gap-3">
          <Button onClick={connect} loading={state === "busy"}>
            Bağlantıyı doğrula
          </Button>
          {state === "ok" && (
            <span className="flex items-center gap-1.5 text-ok">
              <CheckCircle2 className="!size-4" /> Bağlandı
            </span>
          )}
          {state === "fail" && (
            <span className="flex items-center gap-1.5 text-err">
              <CircleDashed className="!size-4" /> Bağlanılamadı
            </span>
          )}
        </div>
      )}
    </>
  );
}
