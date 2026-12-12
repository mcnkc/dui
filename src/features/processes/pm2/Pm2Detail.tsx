import { Play, RotateCw, Sparkles, Square, X } from "lucide-react";
import { useState } from "react";
import { IconButton, TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Pm2App } from "@/types";
import { Pm2Env } from "./Pm2Env";
import { Pm2Info } from "./Pm2Info";
import { Pm2Logs } from "./Pm2Logs";
import { statusTone, type Pm2Action } from "./usePm2";

interface Props {
  app: Pm2App;
  onClose: () => void;
  onAction: (app: Pm2App, a: Pm2Action) => void;
  onAi: (app: Pm2App) => void;
}

/** Side panel for one PM2 app: details/scale, environment and logs. */
export function Pm2Detail({ app, onClose, onAction, onAi }: Props) {
  const [tab, setTab] = useState("logs");
  const tone = statusTone(app.status);
  const online = app.status === "online";
  return (
    <aside className="flex min-h-0 w-[min(560px,48%)] flex-none flex-col border-l border-ln bg-s0">
      <div className="flex h-12 flex-none items-center gap-2 border-b border-ln pl-4 pr-2">
        <b className={cn("dot", tone.dot)} />
        <span className="truncate font-medium">{app.name}</span>
        <span className={cn("badge", tone.badge)}>{tone.label}</span>
        <div className="ml-auto flex items-center gap-0.5">
          {online ? (
            <IconButton label="Durdur" onClick={() => onAction(app, "stop")}>
              <Square />
            </IconButton>
          ) : (
            <IconButton label="Başlat" onClick={() => onAction(app, "start")}>
              <Play />
            </IconButton>
          )}
          <IconButton label="Yeniden başlat" onClick={() => onAction(app, "restart")}>
            <RotateCw />
          </IconButton>
          <IconButton label="AI ile teşhis et" onClick={() => onAi(app)}>
            <Sparkles />
          </IconButton>
          <IconButton label="Paneli kapat" onClick={onClose}>
            <X />
          </IconButton>
        </div>
      </div>
      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { id: "logs", label: "Günlükler" },
          { id: "info", label: "Ayrıntılar" },
          { id: "env", label: "Ortam" },
        ]}
      >
        <TabPanel value="logs" className="flex flex-col overflow-hidden">
          <Pm2Logs key={app.name} app={app} />
        </TabPanel>
        <TabPanel value="info">
          <Pm2Info app={app} />
        </TabPanel>
        <TabPanel value="env" className="flex flex-col overflow-hidden">
          <Pm2Env key={app.pmId} app={app} />
        </TabPanel>
      </Tabs>
    </aside>
  );
}
