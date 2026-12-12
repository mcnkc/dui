import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState, type ReactNode } from "react";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/ipc";
import { systemApi } from "@/services/system";
import { useAi } from "@/stores/ai";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";

/** Shared system info query (same key as the overview page → shared cache). */
export function useSystemInfo() {
  return useServerQuery(["system-info"], systemApi.info, { staleTime: 60_000 });
}

/** Attach context to the AI panel and open it. */
export function askAi(label: string, content: string) {
  useAi.getState().setAttachment({ label, content, source: { kind: "page", page: "system" } });
  useUi.getState().setAiOpen(true);
}

/** Invalidate a server-scoped query key (the server id is prepended like `useServerQuery`). */
export function useInvalidate() {
  const qc = useQueryClient();
  const { serverId } = useActiveServer();
  return useCallback(
    (...key: string[]) => qc.invalidateQueries({ queryKey: [serverId, ...key] }),
    [qc, serverId],
  );
}

/**
 * Wraps a server-side action with busy state and toasts. `run` resolves to the action's
 * result, or `undefined` when it failed (the error is toasted).
 */
export function useAction() {
  const { serverId } = useActiveServer();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(
      id: string,
      errTitle: string,
      fn: (serverId: string) => Promise<T>,
      okTitle?: string,
      okBody?: string,
    ): Promise<T | undefined> => {
      if (!serverId) return undefined;
      setBusy(id);
      try {
        const r = await fn(serverId);
        if (okTitle) toast.ok(okTitle, okBody);
        return r;
      } catch (e) {
        toast.err(errTitle, errorMessage(e));
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [serverId],
  );
  return { busy, run, serverId };
}

/** Small segmented control used for table filters. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string; count?: number }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex items-center gap-0.5 rounded-lg border border-ln p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "h-6 rounded-md px-2.5 text-[12px] text-t3 transition-colors hover:text-t1",
            value === o.id && "bg-s3 text-t1",
          )}
        >
          {o.label}
          {o.count != null && <span className="ml-1.5 text-t3">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Scrollable table wrapper. */
export function TableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("min-h-0 flex-1 overflow-auto", className)}>{children}</div>;
}
