import { AlertTriangle, Loader2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { Button } from "./Button";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("spin text-t3", className)} aria-label="Yükleniyor" />;
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("empty", className)}>
      <div className="flex max-w-[380px] flex-col items-center gap-2 px-6">
        {Icon && (
          <span className="mb-1 grid size-10 place-items-center rounded-xl border border-ln bg-s1 text-t3">
            <Icon />
          </span>
        )}
        <div className="font-medium text-t1">{title}</div>
        {body && <div className="text-[12px] leading-5">{body}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <EmptyState
      className={className}
      icon={AlertTriangle}
      title="Bir şeyler ters gitti"
      body={<span className="selectable break-words">{errorMessage(error)}</span>}
      action={onRetry && <Button onClick={onRetry}>Tekrar dene</Button>}
    />
  );
}

export function LoadingRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2 p-4" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skel h-7" style={{ opacity: 1 - i * 0.12 }} />
      ))}
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex items-start gap-4">
      <div className="min-w-0 flex-1">
        <h1 className="title">{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {actions && <div className="flex flex-none items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Meter({
  value,
  warnAt = 75,
  errAt = 90,
}: {
  value: number | null | undefined;
  warnAt?: number;
  errAt?: number;
}) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div
      className={cn("meter", v >= errAt ? "err" : v >= warnAt ? "warn" : "")}
      role="meter"
      aria-valuenow={v}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ width: `${v}%` }} />
    </div>
  );
}

const RISK_LABEL: Record<string, string> = {
  readOnly: "Salt okunur",
  low: "Düşük risk",
  medium: "Orta risk",
  high: "Yüksek risk",
  critical: "Kritik",
  blocked: "Engellendi",
};

export function RiskBadge({ risk }: { risk: string }) {
  const cls = risk === "readOnly" || risk === "low" ? "" : risk === "medium" ? "warn" : "err";
  return <span className={cn("badge", cls)}>{RISK_LABEL[risk] ?? risk}</span>;
}
