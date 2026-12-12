import { call } from "@/lib/ipc";
import type {
  ArchiveFormat,
  FileContent,
  FileEntry,
  IdNames,
  TransferJob,
  TransferRecord,
  WriteRequest,
  WriteResult,
} from "@/types";

export const filesApi = {
  home: (serverId: string) => call<string>("remote_home", { serverId }),
  list: (serverId: string, path: string) => call<FileEntry[]>("remote_list", { serverId, path }),
  stat: (serverId: string, path: string) => call<FileEntry>("remote_stat", { serverId, path }),
  read: (serverId: string, path: string) => call<FileContent>("remote_read", { serverId, path }),
  write: (serverId: string, request: WriteRequest) =>
    call<WriteResult>("remote_write", { serverId, request }),
  mkdir: (serverId: string, path: string) => call<void>("remote_mkdir", { serverId, path }),
  remove: (serverId: string, paths: string[]) => call<void>("remote_delete", { serverId, paths }),
  rename: (serverId: string, from: string, to: string) => call<void>("remote_rename", { serverId, from, to }),
  moveCopy: (serverId: string, paths: string[], destDir: string, copy: boolean) =>
    call<void>("remote_transfer_within", { serverId, paths, destDir, copy }),
  chmod: (serverId: string, paths: string[], mode: string, recursive: boolean, sudo: boolean) =>
    call<void>("remote_chmod", { serverId, paths, mode, recursive, sudo }),
  chown: (serverId: string, paths: string[], owner: string, group: string | null, recursive: boolean) =>
    call<void>("remote_chown", { serverId, paths, owner, group, recursive }),
  symlink: (serverId: string, target: string, linkPath: string) =>
    call<void>("remote_symlink", { serverId, target, linkPath }),
  compress: (serverId: string, paths: string[], dest: string, format: ArchiveFormat) =>
    call<void>("remote_compress", { serverId, paths, dest, format }),
  extract: (serverId: string, archive: string, destDir: string) =>
    call<void>("remote_extract", { serverId, archive, destDir }),
  search: (serverId: string, root: string, pattern: string, content: boolean) =>
    call<string[]>("remote_search", { serverId, root, pattern, content }),
  dirSize: (serverId: string, path: string) => call<number>("remote_dir_size", { serverId, path }),
  checksum: (serverId: string, path: string, algo: string) =>
    call<string>("remote_checksum", { serverId, path, algo }),
  idNames: (serverId: string) => call<IdNames>("remote_id_names", { serverId }),
};

export const transfersApi = {
  list: () => call<TransferJob[]>("transfers_list"),
  upload: (serverId: string, localPaths: string[], remoteDir: string) =>
    call<string[]>("transfer_upload", { serverId, localPaths, remoteDir }),
  download: (serverId: string, remotePaths: string[], localDir: string) =>
    call<string[]>("transfer_download", { serverId, remotePaths, localDir }),
  pause: (id: string) => call<void>("transfer_pause", { id }),
  resume: (id: string) => call<void>("transfer_resume", { id }),
  cancel: (id: string) => call<void>("transfer_cancel", { id }),
  clear: () => call<void>("transfers_clear"),
  history: (serverId?: string | null) =>
    call<TransferRecord[]>("transfer_history", { serverId: serverId ?? null }),
};
