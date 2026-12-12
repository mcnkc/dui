import { Plus, Rocket } from "lucide-react";
import { useState } from "react";
import { Button, EmptyState, ErrorState, IconButton, LoadingRows } from "@/components/ui";
import { ConnectGate } from "@/features/servers/ConnectGate";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { deployApi } from "@/services/deploy";
import type { Deployment } from "@/types";
import { DeploymentDetail } from "./DeploymentDetail";
import { DeploymentForm } from "./DeploymentForm";
import { useDeployLive } from "./useDeployLive";

type FormState = { mode: "new" } | { mode: "edit"; d: Deployment } | null;

function Deployments() {
  const { serverId } = useActiveServer();
  const { data, isLoading, error, refetch } = useServerQuery(["deployments"], deployApi.list);
  const { runs, adopt } = useDeployLive();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(null);
  const list = data ?? [];
  const selected = list.find((d) => d.id === selectedId) ?? list[0];

  const body = () => {
    if (isLoading) return <LoadingRows rows={6} />;
    if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
    if (!list.length)
      return (
        <EmptyState
          icon={Rocket}
          title="Henüz dağıtım yok"
          body="Bir Git deposunu bu sunucuya bağlayın: DUI kodu çeker, bağımlılıkları kurar, derler ve PM2 ile yayınlar."
          action={
            <Button variant="primary" icon={<Plus />} onClick={() => setForm({ mode: "new" })}>
              Dağıtım oluştur
            </Button>
          }
        />
      );
    return (
      <div className="flex min-h-0 flex-1">
        <nav className="flex w-64 flex-none flex-col border-r border-ln" aria-label="Dağıtımlar">
          <div className="flex h-12 flex-none items-center gap-2 border-b border-ln px-4">
            <span className="flex-1 font-medium">Dağıtımlar</span>
            <IconButton label="Yeni dağıtım" onClick={() => setForm({ mode: "new" })}>
              <Plus />
            </IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2">
            {list.map((d) => {
              const live = runs[d.id];
              const on = selected?.id === d.id;
              return (
                <button
                  key={d.id}
                  onClick={() => setSelectedId(d.id)}
                  aria-current={on}
                  className={cn(
                    "mb-0.5 flex w-full items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-s3",
                    on && "bg-s2 shadow-[inset_2px_0_0_var(--ac)]",
                  )}
                >
                  <b
                    className={cn(
                      "dot",
                      live?.status === "running"
                        ? "warn"
                        : live?.status === "failed"
                          ? "err"
                          : live?.status === "success"
                            ? ""
                            : "off",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate", on ? "text-t1" : "text-t2")}>{d.name}</span>
                    <span className="mono block truncate text-[11px] text-t3">
                      {d.branch} · {d.directory}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
        <div className="min-h-0 flex-1 overflow-auto">
          {selected && (
            <DeploymentDetail
              key={selected.id}
              d={selected}
              live={runs[selected.id]}
              onAdopt={(runId) => adopt(selected.id, runId)}
              onEdit={() => setForm({ mode: "edit", d: selected })}
              onDeleted={() => setSelectedId(null)}
            />
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {body()}
      {form && serverId && (
        <DeploymentForm
          serverId={serverId}
          initial={form.mode === "edit" ? form.d : null}
          onClose={() => setForm(null)}
          onSaved={(id) => {
            setForm(null);
            setSelectedId(id);
          }}
        />
      )}
    </>
  );
}

export default function DeploymentsPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConnectGate feature="Dağıtımlar">
        <Deployments />
      </ConnectGate>
    </div>
  );
}
