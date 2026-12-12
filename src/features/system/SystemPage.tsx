import { CalendarClock, Cog, HardDrive, Info, Package, Users } from "lucide-react";
import { useState } from "react";
import { TabPanel, Tabs, type TabDef } from "@/components/ui";
import { ConnectGate } from "@/features/servers/ConnectGate";
import { CronTab } from "./CronTab";
import { DisksTab } from "./DisksTab";
import { GeneralTab } from "./GeneralTab";
import { PackagesTab } from "./PackagesTab";
import { ServicesTab } from "./ServicesTab";
import { UsersTab } from "./UsersTab";

const TABS: TabDef[] = [
  { id: "general", label: "Genel", icon: <Info /> },
  { id: "services", label: "Servisler", icon: <Cog /> },
  { id: "cron", label: "Zamanlanmış görevler", icon: <CalendarClock /> },
  { id: "users", label: "Kullanıcılar", icon: <Users /> },
  { id: "disks", label: "Diskler", icon: <HardDrive /> },
  { id: "packages", label: "Paketler", icon: <Package /> },
];

function System() {
  const [tab, setTab] = useState("general");
  return (
    <Tabs tabs={TABS} value={tab} onValueChange={setTab}>
      <TabPanel value="general">
        <GeneralTab />
      </TabPanel>
      <TabPanel value="services" className="flex flex-col overflow-hidden">
        <ServicesTab />
      </TabPanel>
      <TabPanel value="cron" className="flex flex-col overflow-hidden">
        <CronTab />
      </TabPanel>
      <TabPanel value="users" className="flex flex-col overflow-hidden">
        <UsersTab />
      </TabPanel>
      <TabPanel value="disks">
        <DisksTab />
      </TabPanel>
      <TabPanel value="packages" className="flex flex-col overflow-hidden">
        <PackagesTab />
      </TabPanel>
    </Tabs>
  );
}

export default function SystemPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConnectGate feature="Sistem yönetimi">
        <System />
      </ConnectGate>
    </div>
  );
}
