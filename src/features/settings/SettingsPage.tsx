import { Bell, Info, KeyRound, Server, ShieldCheck, Sliders } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { AboutSection, PreferencesSection } from "./GeneralSections";
import { AiSection } from "./AiSection";
import { KnownHostsSection } from "./KnownHostsSection";
import { ServersSection } from "./ServersSection";
import { AlertsSection } from "./AlertsSection";

const SECTIONS = [
  { id: "servers", label: "Sunucular", icon: Server, C: ServersSection },
  { id: "ai", label: "DUI AI", icon: KeyRound, C: AiSection },
  { id: "security", label: "Bilinen ana makineler", icon: ShieldCheck, C: KnownHostsSection },
  { id: "alerts", label: "İzleme ve uyarılar", icon: Bell, C: AlertsSection },
  { id: "prefs", label: "Tercihler", icon: Sliders, C: PreferencesSection },
  { id: "about", label: "Hakkında", icon: Info, C: AboutSection },
] as const;

export default function SettingsPage() {
  const [sec, setSec] = useState<(typeof SECTIONS)[number]["id"]>("servers");
  const Current = SECTIONS.find((s) => s.id === sec)!.C;
  return (
    <div className="mx-auto flex max-w-[980px] gap-8">
      <nav className="navs w-[200px] flex-none" aria-label="Ayar bölümleri">
        <h1 className="title mb-4">Ayarlar</h1>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            className={cn("nav", sec === s.id && "on")}
            onClick={() => setSec(s.id)}
            aria-current={sec === s.id ? "page" : undefined}
          >
            <s.icon />
            <span>{s.label}</span>
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 pt-11">
        <Current />
      </div>
    </div>
  );
}
