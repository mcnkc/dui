import {
  Archive,
  File,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderSymlink,
  Link2,
  type LucideIcon,
} from "lucide-react";
import type { FileEntry } from "@/types";

/** Files DUI leaves next to originals: save backups (`x.dui-bak-<time>`) and unfinished transfers (`x.<id>.dui-part`). */
const BACKUP_RE = /\.dui-bak-\d{14}$|\.dui-part$/;
export const isBackupFile = (name: string) => BACKUP_RE.test(name);

export const isDirLike = (e: FileEntry) => e.kind === "dir" || (e.kind === "symlink" && e.targetIsDir);

export function joinRemote(dir: string, name: string): string {
  if (name.startsWith("/")) return name;
  return dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
}

export function parentRemote(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  const i = trimmed.lastIndexOf("/");
  return i <= 0 ? "/" : trimmed.slice(0, i);
}

export function baseNameRemote(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "/";
}

/** `0755`-style octal of the permission bits. */
export const octal = (mode: number) => (mode & 0o7777).toString(8).padStart(3, "0");

const BINARY_EXT = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "bmp",
  "tiff",
  "pdf",
  "zip",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "tar",
  "zst",
  "so",
  "o",
  "a",
  "bin",
  "exe",
  "dll",
  "iso",
  "img",
  "deb",
  "rpm",
  "jar",
  "class",
  "pyc",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "mp3",
  "mp4",
  "mkv",
  "avi",
  "mov",
  "webm",
  "wav",
  "flac",
  "ogg",
  "sqlite",
  "db",
]);
const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "svg"]);
const CODE_EXT = new Set([
  "js",
  "ts",
  "tsx",
  "jsx",
  "json",
  "py",
  "rb",
  "go",
  "rs",
  "php",
  "java",
  "c",
  "h",
  "cpp",
  "sh",
  "yml",
  "yaml",
  "toml",
  "conf",
  "ini",
  "css",
  "html",
  "xml",
  "sql",
  "lua",
]);
const ARCHIVE_RE = /\.(zip|tar|tar\.gz|tgz|gz)$/i;

const ext = (name: string) => {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
};

export const isArchive = (e: FileEntry) => e.kind === "file" && ARCHIVE_RE.test(e.name);
/** Heuristic for "open in editor" on double-click; the backend still detects binaries. */
export const looksText = (e: FileEntry) =>
  e.kind !== "dir" && !BINARY_EXT.has(ext(e.name)) && e.size <= 5 * 1024 * 1024;

export function entryIcon(e: FileEntry): LucideIcon {
  if (e.kind === "dir") return Folder;
  if (e.kind === "symlink") return e.targetIsDir ? FolderSymlink : Link2;
  if (isArchive(e)) return Archive;
  const x = ext(e.name);
  if (IMAGE_EXT.has(x)) return FileImage;
  if (CODE_EXT.has(x)) return FileCode2;
  if (x === "md" || x === "txt" || x === "log") return FileText;
  return File;
}

export type SortKey = "name" | "size" | "mode" | "owner" | "mtime";
export interface SortState {
  key: SortKey;
  asc: boolean;
}

export function sortEntries(
  list: FileEntry[],
  sort: SortState,
  owner: (e: FileEntry) => string,
): FileEntry[] {
  const dir = sort.asc ? 1 : -1;
  const val = (e: FileEntry): string | number => {
    switch (sort.key) {
      case "size":
        return e.size;
      case "mode":
        return e.mode & 0o7777;
      case "owner":
        return owner(e).toLowerCase();
      case "mtime":
        return e.mtime ?? 0;
      default:
        return e.name.toLowerCase();
    }
  };
  return [...list].sort((a, b) => {
    const ad = isDirLike(a);
    const bd = isDirLike(b);
    if (ad !== bd) return ad ? -1 : 1;
    const va = val(a);
    const vb = val(b);
    if (va < vb) return -dir;
    if (va > vb) return dir;
    return a.name.localeCompare(b.name, "tr");
  });
}
