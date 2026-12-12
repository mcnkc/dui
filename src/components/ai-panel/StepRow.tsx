import { Check, Circle, Clock, Loader2, Minus, ShieldAlert, ShieldX, X } from "lucide-react";
import { useState } from "react";
import { Button, Input, RiskBadge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { aiApi } from "@/services/ai";
import { toast } from "@/stores/toast";
import type { StepReview, StepView } from "@/types";
import { UndoButton } from "./UndoButton";

const ICON: Record<string, { cls: string; icon: React.ReactNode }> = {
  done: { cls: "done", icon: <Check /> },
  running: { cls: "run", icon: <Loader2 /> },
  reviewing: { cls: "run", icon: <Loader2 /> },
  awaiting: { cls: "wait", icon: <Clock /> },
  pending: { cls: "", icon: <Circle /> },
  denied: { cls: "", icon: <Minus /> },
  blocked: { cls: "err", icon: <ShieldX /> },
  error: { cls: "err", icon: <X /> },
};

/** Score, verdict and the reviewer's explanation of why a step looks risky. */
export function ReviewNote({ review, compact }: { review: StepReview; compact?: boolean }) {
  const tone = review.failed
    ? "warn"
    : review.verdict === "dangerous" || review.score <= 30
      ? "err"
      : review.verdict === "caution" || review.score < 70
        ? "warn"
        : "ok";
  const label = review.failed
    ? "İnceleme yapılamadı"
    : review.verdict === "dangerous"
      ? "Tehlikeli olabilir"
      : review.verdict === "caution"
        ? "Dikkat"
        : "Güvenli görünüyor";
  return (
    <div className={cn("mt-1.5 rounded-lg border px-2.5 py-2 text-[12px]", `review-${tone}`)}>
      <div className="flex items-center gap-2">
        <span className={cn("badge", tone)}>{label}</span>
        {!review.failed && (
          <span className="mono text-t2">
            güvenlik puanı <b className="text-t1">{review.score}</b>/100
          </span>
        )}
      </div>
      <div className="mt-1 text-t2">{review.summary}</div>
      {!compact && review.concerns.length > 0 && (
        <ul className="m-0 mt-1 pl-4 text-t2">
          {review.concerns.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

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
        {step.status === "reviewing" && <code>Bağımsız güvenlik incelemesi yapılıyor…</code>}
        {step.review &&
          step.status !== "awaiting" &&
          (step.review.verdict !== "safe" || step.review.failed) && (
            <ReviewNote review={step.review} compact />
          )}
        <UndoButton step={step} />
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
      {step.review && <ReviewNote review={step.review} />}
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
