import { call } from "@/lib/ipc";
import type {
  AiMode,
  ConnStatus,
  HostKeyInfo,
  ImportedHost,
  KnownHost,
  ServerInput,
  ServerProfile,
} from "@/types";

export const serversApi = {
  list: () => call<ServerProfile[]>("servers_list"),
  create: (input: ServerInput) => call<ServerProfile>("server_create", { input }),
  update: (id: string, input: ServerInput) => call<ServerProfile>("server_update", { id, input }),
  remove: (id: string) => call<void>("server_delete", { id }),
  setFavorite: (id: string, favorite: boolean) => call<void>("server_set_favorite", { id, favorite }),
  setAiMode: (id: string, mode: AiMode) => call<void>("server_set_ai_mode", { id, mode }),
  connect: (id: string) => call<ConnStatus>("server_connect", { id }),
  disconnect: (id: string) => call<void>("server_disconnect", { id }),
  statuses: () => call<ConnStatus[]>("connection_statuses"),
  test: (input: ServerInput, existingId?: string) =>
    call<number>("server_test", { input, existingId: existingId ?? null }),
  trustHostKey: (info: HostKeyInfo) => call<void>("host_key_trust", { info }),
  knownHosts: () => call<KnownHost[]>("known_hosts_list"),
  removeKnownHost: (host: string, port: number) => call<void>("known_host_remove", { host, port }),
  importPreview: () => call<ImportedHost[]>("ssh_config_import_preview"),
};
