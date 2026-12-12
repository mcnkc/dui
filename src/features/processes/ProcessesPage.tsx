import { Boxes, Cpu } from "lucide-react";
import { useState } from "react";
import { TabPanel, Tabs } from "@/components/ui";
import { ConnectGate } from "@/features/servers/ConnectGate";
import { Pm2Tab } from "./pm2/Pm2Tab";
import { SystemProcesses } from "./system/SystemProcesses";

export default function ProcessesPage() {
  const [tab, setTab] = useState("pm2");
  return (
    <ConnectGate feature="Süreç yönetimi">
      <div className="flex min-h-0 flex-1 flex-col">
        <Tabs
          value={tab}
          onValueChange={setTab}
          tabs={[
            { id: "pm2", label: "PM2", icon: <Boxes /> },
            { id: "system", label: "Sistem süreçleri", icon: <Cpu /> },
          ]}
        >
          <TabPanel value="pm2" className="flex flex-col overflow-hidden">
            <Pm2Tab />
          </TabPanel>
          <TabPanel value="system" className="flex flex-col overflow-hidden">
            <SystemProcesses />
          </TabPanel>
        </Tabs>
      </div>
    </ConnectGate>
  );
}
