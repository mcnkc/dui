import { Check, Circle, Clock, Loader2, Minus, ShieldAlert, ShieldX, X } from "lucide-react";
import { useState } from "react";
import { Button, Input, RiskBadge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { aiApi } from "@/services/ai";
import { toast } from "@/stores/toast";
import type { StepView } from "@/types";

const ICON: Record<string, { cls: string; icon: React.ReactNode }> = {
  done: { cls: "done", icon: <Check /> },
  running: { cls: "run", icon: <Loader2 /> },
  awaiting: { cls: "wait", icon: <Clock /> },
  pending: { cls: "", icon: <Circle /> },
  denied: { cls: "", icon: <Minus /> },
  blocked: { cls: "err", icon: <ShieldX /> },
  error: { cls: "err", icon: <X /> },
};

export function StepRow({ step }: { step: StepView }) {
  const ic = ICON[step.status] ?? ICON.pending;
  return (
    <div className="step">
      <span className={cn("si", ic.cls)}>{ic.icon}</span>
      <div className="min-w-0 flex-1">
        <span className="n">{step.title}</span>
        {step.preview && <code>{step.preview.split("\n")[0]}</code>}
        {step.result && (step.status === "done" || step.status === "error") && (
          <code className={cn("mt-1 max-h-24 overflow-auto", step.status === "error" && "!text-err")}>
            {step.result}
          </code>
        )}
        {step.status === "denied" && <code>Reddedildi · hiçbir şey değişmedi</code>}
        {step.status === "blocked" && (
          <code className="!text-err">DUI güvenlik nedeniyle engelledi: {step.reasons.join(", ")}</code>
        )}
      </div>
    </div>
  );
}

export function ApprovalCard({ step, serverName }: { step: StepView; serverName: string }) {
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const manual = step.decision === "manual";
  const critical = step.decision === "confirm";
  const respond = async (approve: boolean) => {
    setBusy(true);
    try {
      await aiApi.respond(step.id, approve, critical ? typed : undefined);
    } catch (e) {
      toast.err("Yanıt gönderilemedi", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="apv">
      <div className="lb">
        <ShieldAlert />
        {manual ? "Elle yürütme" : critical ? "Kritik işlem — onay gerekli" : "Onay gerekli"}
        <span className="ml-auto">
          <RiskBadge risk={step.risk} />
        </span>
      </div>
      <p>
        {step.title}
        {step.reasons.length > 0 && <span className="text-t3"> · {step.reasons.join(", ")}</span>} ·{" "}
        <b className="font-medium text-t1">{serverName}</b>
      </p>
      <div className="cmd mono">{step.tool === "execute_command" ? `$ ${step.preview}` : step.preview}</div>
      {critical && (
        <div className="mt-2">
          <div className="label">
            Onaylamak için sunucu adını yazın: <b className="mono text-t1">{serverName}</b>
          </div>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
      )}
      <div className="btns">
        <Button onClick={() => respond(false)} disabled={busy}>
          {manual ? "Atla" : "Reddet"}
        </Button>
        <Button
          variant="primary"
          loading={busy}
          disabled={critical && typed.trim() !== serverName}
          onClick={() => respond(true)}
        >
          {manual ? "Çalıştır" : "Onayla"}
        </Button>
      </div>
    </div>
  );
}
