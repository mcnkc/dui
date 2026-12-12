import { call } from "@/lib/ipc";
import type { ActivityEntry, AppInfo, Assessment, ExecOutput, FileEntry, Snippet } from "@/types";

export const settingsApi = {
  all: () => call<Record<string, unknown>>("settings_all"),
  set: (key: string, value: unknown) => call<void>("settings_set", { key, value }),
};

export const activityApi = {
  list: (serverId?: string | null, category?: string | null, limit = 300) =>
    call<ActivityEntry[]>("activity_list", { serverId: serverId ?? null, category: category ?? null, limit }),
  clear: () => call<void>("activity_clear"),
};

export const snippetsApi = {
  list: (serverId?: string | null) => call<Snippet[]>("snippets_list", { serverId: serverId ?? null }),
  save: (s: {
    id?: string | null;
    name: string;
    command: string;
    serverId?: string | null;
    favorite: boolean;
  }) =>
    call<string>("snippet_save", {
      id: s.id ?? null,
      name: s.name,
      command: s.command,
      serverId: s.serverId ?? null,
      favorite: s.favorite,
    }),
  remove: (id: string) => call<void>("snippet_delete", { id }),
};

export const commandApi = {
  assess: (command: string) => call<Assessment>("command_assess", { command }),
  run: (serverId: string, command: string, opId?: string, timeoutSecs?: number) =>
    call<ExecOutput>("command_run", {
      serverId,
      command,
      opId: opId ?? null,
      timeoutSecs: timeoutSecs ?? null,
    }),
  cancel: (opId: string) => call<boolean>("op_cancel", { opId }),
};

export const localApi = {
  home: () => call<string>("local_home"),
  roots: () => call<string[]>("local_roots"),
  list: (path: string) => call<FileEntry[]>("local_list", { path }),
  parent: (path: string) => call<string | null>("local_parent", { path }),
  checksum: (path: string) => call<string>("local_checksum", { path }),
};

export const appApi = {
  info: () => call<AppInfo>("app_info"),
};
