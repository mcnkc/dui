import { call } from "@/lib/ipc";
import type { DiskUsage, LinuxGroup, LinuxUser, PackageUpdate, Service, SystemInfo } from "@/types";

export interface BlockDevice {
  name: string;
  size: number | string;
  type: string;
  mountpoint: string | null;
  fstype: string | null;
  model: string | null;
  children?: BlockDevice[];
}

export const systemApi = {
  info: (serverId: string) => call<SystemInfo>("system_info", { serverId }),
  disks: (serverId: string) =>
    call<[DiskUsage[], { blockdevices?: BlockDevice[] } | null]>("system_disks", { serverId }),
  meminfo: (serverId: string) => call<Record<string, number>>("system_meminfo", { serverId }),
  setHostname: (serverId: string, name: string) => call<void>("system_set_hostname", { serverId, name }),
  setTimezone: (serverId: string, tz: string) => call<void>("system_set_timezone", { serverId, tz }),
  timezones: (serverId: string) => call<string[]>("system_timezones", { serverId }),
  services: (serverId: string) => call<Service[]>("services_list", { serverId }),
  serviceAction: (serverId: string, name: string, action: string) =>
    call<string>("service_action", { serverId, name, action }),
  serviceStatus: (serverId: string, name: string) => call<string>("service_status", { serverId, name }),
  serviceLogs: (serverId: string, name: string, lines: number) =>
    call<string>("service_logs", { serverId, name, lines }),
  cronGet: (serverId: string, user?: string | null) =>
    call<string>("cron_get", { serverId, user: user ?? null }),
  cronSet: (serverId: string, text: string, user?: string | null) =>
    call<void>("cron_set", { serverId, user: user ?? null, text }),
  users: (serverId: string) => call<[LinuxUser[], LinuxGroup[]]>("users_list", { serverId }),
  createUser: (serverId: string, name: string, shell: string | null, createHome: boolean, groups: string[]) =>
    call<void>("user_create", { serverId, name, shell, createHome, groups }),
  deleteUser: (serverId: string, name: string, removeHome: boolean) =>
    call<void>("user_delete", { serverId, name, removeHome }),
  addToGroup: (serverId: string, user: string, group: string) =>
    call<void>("user_add_group", { serverId, user, group }),
  createGroup: (serverId: string, name: string) => call<void>("group_create", { serverId, name }),
  updates: (serverId: string, manager: string) =>
    call<PackageUpdate[]>("packages_updates", { serverId, manager }),
  packages: (
    serverId: string,
    manager: string,
    op: "install" | "remove" | "upgrade" | "upgrade-all",
    packages: string[],
  ) => call<string>("packages_operate", { serverId, manager, op, packages }),
  searchPackages: (serverId: string, manager: string, query: string) =>
    call<string>("packages_search", { serverId, manager, query }),
};
