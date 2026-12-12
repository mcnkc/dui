import {
  Activity,
  Code2,
  Cpu,
  Folder,
  HardDrive,
  History,
  LayoutDashboard,
  Network,
  Rocket,
  Settings,
  Terminal,
  type LucideIcon,
} from "lucide-react";
import type { PageId } from "@/stores/ui";

export interface NavItemDef {
  id: PageId;
  label: string;
  icon: LucideIcon;
}

export const NAV: [string, NavItemDef[]][] = [
  [
    "Çalışma alanı",
    [
      { id: "overview", label: "Genel Bakış", icon: LayoutDashboard },
      { id: "files", label: "Dosya Yöneticisi", icon: Folder },
      { id: "terminal", label: "Terminal", icon: Terminal },
      { id: "editor", label: "Kod Editörü", icon: Code2 },
    ],
  ],
  [
    "Yönetim",
    [
      { id: "monitoring", label: "İzleme", icon: Activity },
      { id: "processes", label: "Süreçler", icon: Cpu },
      { id: "network", label: "Ağ", icon: Network },
      { id: "system", label: "Sistem", icon: HardDrive },
    ],
  ],
  ["Araçlar", [{ id: "deployments", label: "Dağıtımlar", icon: Rocket }]],
];

export const BOTTOM_NAV: NavItemDef[] = [
  { id: "activity", label: "Etkinlik Geçmişi", icon: History },
  { id: "settings", label: "Ayarlar", icon: Settings },
];

export const ALL_NAV: NavItemDef[] = [...NAV.flatMap(([, items]) => items), ...BOTTOM_NAV];
