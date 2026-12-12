import { ArrowLeftRight, Cable, Radio, Shield, Wrench } from "lucide-react";
import { useState } from "react";
import { TabPanel, Tabs } from "@/components/ui";
import { ConnectGate } from "@/features/servers/ConnectGate";
import { ConnectionsTab } from "./ConnectionsTab";
import { FirewallTab } from "./FirewallTab";
import { PortsTab } from "./PortsTab";
import { ToolsTab } from "./ToolsTab";
import { TunnelsTab } from "./TunnelsTab";

const TABS = [
  { id: "tunnels", label: "Tüneller", icon: <Cable /> },
  { id: "ports", label: "Portlar", icon: <Radio /> },
  { id: "connections", label: "Bağlantılar", icon: <ArrowLeftRight /> },
  { id: "tools", label: "Araçlar", icon: <Wrench /> },
  { id: "firewall", label: "Güvenlik duvarı", icon: <Shield /> },
];

const FLEX = "flex flex-col overflow-hidden";

export default function NetworkPage() {
  const [tab, setTab] = useState("tunnels");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConnectGate feature="Ağ yönetimi">
        <Tabs tabs={TABS} value={tab} onValueChange={setTab}>
          <TabPanel value="tunnels" className={FLEX}>
            <TunnelsTab />
          </TabPanel>
          <TabPanel value="ports" className={FLEX}>
            <PortsTab />
          </TabPanel>
          <TabPanel value="connections" className={FLEX}>
            <ConnectionsTab />
          </TabPanel>
          <TabPanel value="tools">
            <ToolsTab />
          </TabPanel>
          <TabPanel value="firewall">
            <FirewallTab />
          </TabPanel>
        </Tabs>
      </ConnectGate>
    </div>
  );
}
