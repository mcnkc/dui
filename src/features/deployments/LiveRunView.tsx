import { Check, Circle, Loader2, Sparkles, Square, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { RUN_STATUS, STEP_CLONE, STEP_PULL, STEP_ROLLBACK, type PlanStep } from "./pipeline";
import type { LiveRun } from "./useDeployLive";

const ICON: Record<string, { cls: string; icon: ReactNode }> = {
  done: { cls: "done", icon: <Check /> },
  running: { cls: "run", icon: <Loader2 /> },
  error: { cls: "err", icon: <X /> },
  pending: { cls: "", icon: <Circle /> },
};
const GIT_STEPS = [STEP_CLONE, STEP_PULL, STEP_ROLLBACK];

/** Live pipeline view: step list (AI panel visual language) + auto-scrolling log. */
export function LiveRunView({
  live,
  plan,
  busy,
  onCancel,
  onAnalyze,
}: {
  live: LiveRun;
  plan: PlanStep[];
  busy: boolean;
  onCancel: () => void;
  onAnalyze: () => void;
}) {
  const logRef = useRef<HTMLPreElement>(null);
  const stick = useRef(true);
  const running = live.status === "running";
  const seen = new Set(live.steps.map((s) => s.name));
  const pending = running
    ? plan
        .filter((p) => !GIT_STEPS.includes(p.label) && !seen.has(p.label))
        .map((p) => ({ name: p.label, status: "pending" }))
    : [];
  const steps = [...live.steps, ...pending];
  const st = RUN_STATUS[live.status] ?? { label: live.status, cls: "" };

  useEffect(() => {
    const el = logRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [live.log]);

  return (
    <div className="card">
      <div className="ch mb-3">
        <h2 className="flex items-center gap-2">
          {running ? "Dağıtım sürüyor" : "Son dağıtım"}
          <span className={cn("badge", st.cls)}>{st.label}</span>
        </h2>
        <span className="flex items-center gap-2">
          {live.status === "failed" && (
            <Button icon={<Sparkles />} onClick={onAnalyze}>
              AI ile analiz et
            </Button>
          )}
          {running && (
            <Button variant="danger" icon={<Square />} loading={busy} onClick={onCancel}>
              İptal
            </Button>
          )}
        </span>
      </div>
      <div className="steps mb-3">
        {steps.length === 0 && (
          <div className="step">
            <span className="si run">
              <Loader2 />
            </span>
            <span className="n">Hazırlanıyor…</span>
          </div>
        )}
        {steps.map((s) => {
          const ic = ICON[s.status] ?? ICON.pending;
          return (
            <div key={s.name} className="step">
              <span className={cn("si", ic.cls)}>{ic.icon}</span>
              <span className={cn("n", s.status === "pending" && "!text-t3")}>{s.name}</span>
            </div>
          );
        })}
      </div>
      <pre
        ref={logRef}
        className="pre h-[320px]"
        aria-live="polite"
        aria-label="Dağıtım günlüğü"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {live.log || "Günlük bekleniyor…"}
      </pre>
    </div>
  );
}
