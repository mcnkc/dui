import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/sidebar/Sidebar";
import { Button, ConfirmDialog, Toaster } from "@/components/ui";
import { HostKeyDialog } from "@/features/servers/HostKeyDialog";
import { EMPTY_SERVER } from "@/features/servers/ServerFormDialog";
import { cn } from "@/lib/cn";
import { settingsApi } from "@/services/general";
import { useServers } from "@/stores/servers";
import type { AiMode, ServerInput, ServerProfile } from "@/types";
import {
  AiKeyStep,
  CompleteStep,
  PermissionStep,
  ServerStep,
  WelcomeStep,
  WorkspaceStep,
  type WorkspacePrefs,
} from "./steps";

const STEPS = ["Hoş geldiniz", "Sunucu", "DUI AI", "İzinler", "Çalışma alanı", "Doğrulama"];

export interface WizardState {
  server: ServerInput;
  saved: ServerProfile | null;
  aiModel: string | null;
  mode: AiMode;
  prefs: WorkspacePrefs;
}

export function OnboardingWizard({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [st, setSt] = useState<WizardState>({
    server: EMPTY_SERVER,
    saved: null,
    aiModel: null,
    mode: "ask",
    prefs: { sidebarOpen: true, aiOpen: false, intervalSec: 3 },
  });

  // Resume where the user left off.
  useEffect(() => {
    settingsApi
      .all()
      .then((s) => {
        const n = Number(s["onboarding.step"] ?? 0);
        if (n > 0 && n < STEPS.length) setStep(n);
      })
      .catch(() => undefined);
  }, []);

  const goTo = (n: number) => {
    setStep(n);
    void settingsApi.set("onboarding.step", n);
  };

  const finish = async () => {
    await settingsApi.set("onboarding.completed", true);
    await settingsApi.set("onboarding.step", 0);
    await settingsApi.set("ai.defaultMode", st.mode);
    await settingsApi.set("monitoring.intervalSec", st.prefs.intervalSec);
    localStorage.setItem(
      "dui-ui",
      JSON.stringify({
        state: { sidebarOpen: st.prefs.sidebarOpen, aiOpen: st.prefs.aiOpen, page: "overview" },
        version: 0,
      }),
    );
    if (st.saved) useServers.getState().setActive(st.saved.id);
    await qc.invalidateQueries();
    onDone();
  };

  const update = (p: Partial<WizardState>) => setSt((s) => ({ ...s, ...p }));
  const body = [
    <WelcomeStep key="w" />,
    <ServerStep key="s" st={st} update={update} />,
    <AiKeyStep key="a" st={st} update={update} />,
    <PermissionStep key="p" st={st} update={update} />,
    <WorkspaceStep key="ws" st={st} update={update} />,
    <CompleteStep key="c" st={st} />,
  ][step];

  return (
    <div className="grid h-full place-items-center overflow-auto bg-bg p-6">
      <div className="w-[min(640px,100%)]">
        <div className="mb-6 flex items-center gap-3">
          <Logo />
          <span className="bn">DUI</span>
          <span className="bm">Kurulum</span>
          <span className="ml-auto text-[12px] text-t3">
            {step + 1} / {STEPS.length}
          </span>
        </div>
        <div className="mb-4 flex gap-1.5" aria-label="Adımlar">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1">
              <div className={cn("h-[3px] rounded-full", i <= step ? "bg-ac" : "bg-s3")} />
              <div className={cn("mt-1.5 text-[11px]", i === step ? "text-t1" : "text-t3")}>{s}</div>
            </div>
          ))}
        </div>
        <div className="card !p-6">{body}</div>
        <div className="mt-4 flex items-center gap-2">
          {step > 0 && (
            <Button icon={<ArrowLeft />} onClick={() => goTo(step - 1)}>
              Geri
            </Button>
          )}
          <span className="flex-1" />
          {step < STEPS.length - 1 && step > 0 && (
            <Button onClick={() => goTo(step + 1)} className="text-t3">
              Bu adımı atla
            </Button>
          )}
          {step === 0 && (
            <Button onClick={finish} className="text-t3">
              Kurulumu atla
            </Button>
          )}
          {step < STEPS.length - 1 ? (
            <Button variant="primary" onClick={() => goTo(step + 1)}>
              Devam <ArrowRight />
            </Button>
          ) : (
            <Button variant="primary" icon={<Check />} onClick={finish}>
              DUI’yi başlat
            </Button>
          )}
        </div>
      </div>
      <HostKeyDialog />
      <ConfirmDialog />
      <Toaster />
    </div>
  );
}
