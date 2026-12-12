import { call } from "@/lib/ipc";
import type { Deployment, DeploymentRun } from "@/types";

export const deployApi = {
  list: (serverId: string) => call<Deployment[]>("deployments_list", { serverId }),
  save: (deployment: Deployment) => call<string>("deployment_save", { deployment }),
  remove: (id: string) => call<void>("deployment_delete", { id }),
  run: (id: string, rollbackTo?: string | null) =>
    call<string>("deployment_run", { id, rollbackTo: rollbackTo ?? null }),
  cancel: (id: string) => call<boolean>("deployment_cancel", { id }),
  runs: (id: string) => call<DeploymentRun[]>("deployment_runs", { id }),
  branches: (serverId: string, repoUrl: string) => call<string[]>("git_branches", { serverId, repoUrl }),
};
