import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Rocket, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "@/components/ui";
import { errorMessage } from "@/lib/ipc";
import { deployApi } from "@/services/deploy";
import { useAi } from "@/stores/ai";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import type { Deployment, DeploymentRun } from "@/types";
import { LiveRunView } from "./LiveRunView";
import { logTail, planSteps, shortHash } from "./pipeline";
import { PlanCard } from "./PlanCard";
import { RunHistory } from "./RunHistory";
import type { LiveRun } from "./useDeployLive";

function analyze(d: Deployment, log: string, when: string) {
  useAi.getState().setAttachment({
    label: `${d.name} dağıtımı başarısız · ${when}`,
    content: `Depo: ${d.repoUrl} (${d.branch})\nDizin: ${d.directory}\n\nGünlüğün son kısmı:\n${logTail(log)}`,
  });
  useUi.getState().setAiOpen(true);
}

export function DeploymentDetail({
  d,
  live,
  onAdopt,
  onEdit,
  onDeleted,
}: {
  d: Deployment;
  live: LiveRun | undefined;
  onAdopt: (runId: string) => void;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<"run" | "cancel" | "delete" | null>(null);
  const running = live?.status === "running";
  const plan = planSteps(d);

  const start = async (rollback?: DeploymentRun) => {
    const ok = await confirm(
      rollback
        ? {
            title: `${shortHash(rollback.commitHash)} sürümüne geri dönülsün mü?`,
            body: `${d.directory} içinde git reset --hard ${shortHash(rollback.commitHash)} yapılacak, ardından kurulum, derleme ve PM2 adımları yeniden çalışacak.`,
            danger: true,
            confirmLabel: "Geri al",
          }
        : {
            title: `${d.name} dağıtılsın mı?`,
            body: `${d.branch} dalı ${d.directory} dizinine çekilecek ve özetteki komutlar sırayla çalışacak.`,
            confirmLabel: "Dağıt",
          },
    );
    if (!ok) return;
    setBusy("run");
    try {
      const runId = await deployApi.run(d.id, rollback?.commitHash ?? null);
      onAdopt(runId);
    } catch (e) {
      toast.err("Dağıtım başlatılamadı", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy("cancel");
    try {
      const ok = await deployApi.cancel(d.id);
      if (!ok) toast.warn("İptal edilemedi", "Çalışan bir dağıtım bulunamadı.");
    } catch (e) {
      toast.err("İptal edilemedi", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: `${d.name} silinsin mi?`,
      body: "Dağıtım yapılandırması ve geçmişi silinir. Sunucudaki dosyalar ve PM2 uygulaması yerinde kalır.",
      danger: true,
      confirmLabel: "Sil",
      typeToConfirm: d.name,
    });
    if (!ok) return;
    setBusy("delete");
    try {
      await deployApi.remove(d.id);
      await qc.invalidateQueries({ queryKey: [d.serverId, "deployments"] });
      toast.ok("Dağıtım silindi", d.name);
      onDeleted();
    } catch (e) {
      toast.err("Silinemedi", errorMessage(e));
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-6">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="title truncate">{d.name}</h1>
          <div className="sub mono truncate text-[12px]">
            {d.repoUrl} · {d.branch}
          </div>
        </div>
        <IconButton label="Düzenle" onClick={onEdit} disabled={running}>
          <Pencil />
        </IconButton>
        <IconButton label="Sil" onClick={remove} disabled={running || busy === "delete"}>
          <Trash2 />
        </IconButton>
        <Button
          variant="primary"
          icon={<Rocket />}
          loading={busy === "run"}
          disabled={running}
          onClick={() => start()}
        >
          Dağıt
        </Button>
      </div>
      {live && (
        <LiveRunView
          live={live}
          plan={plan}
          busy={busy === "cancel"}
          onCancel={cancel}
          onAnalyze={() => analyze(d, live.log, "son çalıştırma")}
        />
      )}
      <PlanCard d={d} plan={plan} />
      <RunHistory
        deploymentId={d.id}
        running={running}
        onRollback={(r) => start(r)}
        onAnalyze={(r) => analyze(d, r.log, r.startedAt)}
      />
    </div>
  );
}
