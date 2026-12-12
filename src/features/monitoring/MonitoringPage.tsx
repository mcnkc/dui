import { Activity, ScrollText } from "lucide-react";
import { useState } from "react";
import { TabPanel, Tabs } from "@/components/ui";
import { ConnectGate } from "@/features/servers/ConnectGate";
import { LogsTab } from "./LogsTab";
import { ResourcesTab } from "./ResourcesTab";

const TABS = [
  { id: "resources", label: "Kaynaklar", icon: <Activity /> },
  { id: "logs", label: "Loglar", icon: <ScrollText /> },
];

export default function MonitoringPage() {
  const [tab, setTab] = useState("resources");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConnectGate feature="İzleme">
        <Tabs tabs={TABS} value={tab} onValueChange={setTab}>
          <TabPanel value="resources">
            <ResourcesTab />
          </TabPanel>
          <TabPanel value="logs" className="flex flex-col overflow-hidden">
            <LogsTab />
          </TabPanel>
        </Tabs>
      </ConnectGate>
    </div>
  );
}
