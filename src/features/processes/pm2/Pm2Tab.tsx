import { Boxes, FileCode2, PackageX, Plus, RefreshCw, Terminal } from "lucide-react";
import { useState } from "react";
import { Button, EmptyState, ErrorState, IconButton, LoadingRows, Switch } from "@/components/ui";
import { sendToTerminal } from "@/features/terminal/bus";
import { useActiveServer } from "@/hooks/useActiveServer";
import { cn } from "@/lib/cn";
import { useUi } from "@/stores/ui";
import type { Pm2App } from "@/types";
import { diagnoseWithAi } from "./ai";
import { EcosystemDialog } from "./EcosystemDialog";
import { GlobalMenu } from "./GlobalMenu";
import { NewAppDialog } from "./NewAppDialog";
import { OutputDialog, type CommandOutput } from "./OutputDialog";
import { Pm2Detail } from "./Pm2Detail";
import { Pm2Table } from "./Pm2Table";
import { usePm2Action, usePm2Status, type Pm2Action } from "./usePm2";

function NotInstalled() {
  const go = useUi((s) => s.go);
  return (
    <EmptyState
      icon={PackageX}
      title="PM2 kurulu değil"
      body="Bu sunucuda pm2 komutu bulunamadı (oturum açma kabuğunun PATH'inde arandı). PM2, Node.js süreç yöneticisidir; kurmak için Node.js ve npm gerekir."
      action={
        <Button
          variant="primary"
          icon={<Terminal />}
          onClick={() => {
            sendToTerminal("npm install -g pm2");
            go("terminal");
          }}
        >
          Terminalde kur
        </Button>
      }
    />
  );
}

export function Pm2Tab() {
  const { serverId } = useActiveServer();
  const [auto, setAuto] = useState(true);
  const { data, isLoading, error, refetch, isFetching } = usePm2Status(!auto);
  const runAction = usePm2Action();
  const [selected, setSelected] = useState<number | null>(null);
  const [dialog, setDialog] = useState<"new" | "eco" | null>(null);
  const [output, setOutput] = useState<CommandOutput | null>(null);

  const apps = data?.apps ?? [];
  const current = apps.find((a) => a.pmId === selected) ?? null;
  const onAction = (app: Pm2App, a: Pm2Action) => {
    void runAction(app, a).then((ok) => {
      if (ok && a === "delete" && selected === app.pmId) setSelected(null);
    });
  };
  const onAi = (app: Pm2App) => {
    if (serverId) void diagnoseWithAi(serverId, app);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="toolbar">
        <Button
          variant="primary"
          icon={<Plus />}
          disabled={!data?.installed}
          onClick={() => setDialog("new")}
        >
          Yeni uygulama
        </Button>
        <Button icon={<FileCode2 />} disabled={!data?.installed} onClick={() => setDialog("eco")}>
          Ecosystem
        </Button>
        {data?.installed && <GlobalMenu onOutput={setOutput} />}
        <div className="ml-auto flex items-center gap-3">
          {data?.version && <span className="mono text-[12px] text-t3">pm2 {data.version}</span>}
          <label className="flex items-center gap-2 text-[12px] text-t2">
            Otomatik yenile
            <Switch label="Otomatik yenile (5 sn)" checked={auto} onCheckedChange={setAuto} />
          </label>
          <IconButton label="Yenile" onClick={() => void refetch()}>
            <RefreshCw className={cn(isFetching && "spin")} />
          </IconButton>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          {isLoading && <LoadingRows />}
          {error && <ErrorState error={error} onRetry={() => void refetch()} />}
          {data && !data.installed && <NotInstalled />}
          {data?.installed && apps.length === 0 && (
            <EmptyState
              icon={Boxes}
              title="PM2 uygulaması yok"
              body="PM2 kurulu ancak yönetilen süreç yok. Yeni bir uygulama başlatın veya bir ecosystem dosyası kullanın."
              action={
                <Button variant="primary" icon={<Plus />} onClick={() => setDialog("new")}>
                  Yeni uygulama
                </Button>
              }
            />
          )}
          {apps.length > 0 && (
            <Pm2Table
              apps={apps}
              selected={selected}
              onSelect={setSelected}
              onAction={onAction}
              onAi={onAi}
            />
          )}
        </div>
        {current && (
          <Pm2Detail app={current} onClose={() => setSelected(null)} onAction={onAction} onAi={onAi} />
        )}
      </div>
      <NewAppDialog open={dialog === "new"} onClose={() => setDialog(null)} onOutput={setOutput} />
      <EcosystemDialog open={dialog === "eco"} onClose={() => setDialog(null)} onOutput={setOutput} />
      <OutputDialog output={output} onClose={() => setOutput(null)} />
    </div>
  );
}
