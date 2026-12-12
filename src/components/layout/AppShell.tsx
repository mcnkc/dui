import { lazy, Suspense, type ReactNode } from "react";
import { AiPanel } from "@/components/ai-panel/AiPanel";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { ConfirmDialog, Spinner, Toaster } from "@/components/ui";
import { HostKeyDialog } from "@/features/servers/HostKeyDialog";
import { ServerFormDialog } from "@/features/servers/ServerFormDialog";
import { cn } from "@/lib/cn";
import { useUi, type PageId } from "@/stores/ui";
import { CommandPalette } from "./CommandPalette";
import { EventBridge } from "./EventBridge";
import { TopBar } from "./TopBar";
import { HealthWatcher, MetricsPoller } from "@/features/monitoring/MetricsPoller";
import { StartupUpdateCheck } from "@/features/settings/updates";

const pages: Record<PageId, React.LazyExoticComponent<() => ReactNode>> = {
  overview: lazy(() => import("@/features/dashboard/OverviewPage")),
  files: lazy(() => import("@/features/files/FilesPage")),
  terminal: lazy(() => import("@/features/terminal/TerminalPage")),
  editor: lazy(() => import("@/features/editor/EditorPage")),
  monitoring: lazy(() => import("@/features/monitoring/MonitoringPage")),
  processes: lazy(() => import("@/features/processes/ProcessesPage")),
  network: lazy(() => import("@/features/network/NetworkPage")),
  system: lazy(() => import("@/features/system/SystemPage")),
  deployments: lazy(() => import("@/features/deployments/DeploymentsPage")),
  activity: lazy(() => import("@/features/activity/ActivityPage")),
  settings: lazy(() => import("@/features/settings/SettingsPage")),
};

/** Pages whose live sessions must survive navigation stay mounted once visited. */
const KEEP_ALIVE: PageId[] = ["terminal", "editor"];
/** Pages that manage their own padding / scrolling. */
const FLUSH: PageId[] = [
  "files",
  "terminal",
  "editor",
  "processes",
  "network",
  "system",
  "deployments",
  "monitoring",
];

function PageHost() {
  const page = useUi((s) => s.page);
  const visited = useUi((s) => s.visited);
  const mounted = Array.from(new Set([page, ...visited.filter((p) => KEEP_ALIVE.includes(p))]));
  return (
    <Suspense
      fallback={
        <div className="empty">
          <Spinner />
        </div>
      }
    >
      {mounted.map((id) => {
        const Page = pages[id];
        const active = id === page;
        return (
          <div
            key={id}
            className={cn("view", FLUSH.includes(id) && "flush", !active && "hidden")}
            aria-hidden={!active}
          >
            <Page />
          </div>
        );
      })}
    </Suspense>
  );
}

export function AppShell() {
  return (
    <div className="app">
      <EventBridge />
      <MetricsPoller />
      <HealthWatcher />
      <StartupUpdateCheck />
      <Sidebar />
      <section className="main">
        <TopBar />
        <PageHost />
      </section>
      <AiPanel />
      <CommandPalette />
      <ServerFormDialog />
      <HostKeyDialog />
      <ConfirmDialog />
      <Toaster />
    </div>
  );
}
