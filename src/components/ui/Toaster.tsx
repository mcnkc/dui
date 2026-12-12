import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useToasts } from "@/stores/toast";

const ICON = {
  ok: <CheckCircle2 className="text-ok" />,
  info: <Info className="text-ac" />,
  warn: <AlertTriangle className="text-warn" />,
  err: <XCircle className="text-err" />,
};

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <span className="mt-0.5">{ICON[t.kind]}</span>
          <div className="min-w-0 flex-1">
            <div className="font-medium">{t.title}</div>
            {t.body && <div className="selectable mt-0.5 break-words text-[12px] text-t3">{t.body}</div>}
          </div>
          <button className="ib -mr-1 -mt-1 size-6" aria-label="Kapat" onClick={() => dismiss(t.id)}>
            <X />
          </button>
        </div>
      ))}
    </div>
  );
}
