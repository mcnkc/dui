import { useQueryClient } from "@tanstack/react-query";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useCallback, useMemo } from "react";
import { openInEditor } from "@/features/editor/editorStore";
import { errorMessage } from "@/lib/ipc";
import { bytes, unixTime } from "@/lib/format";
import { filesApi, transfersApi } from "@/services/files";
import { useAi } from "@/stores/ai";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import type { FileEntry } from "@/types";
import { useFiles } from "./filesStore";
import { isDirLike, looksText, octal, parentRemote } from "./fileUtils";

/** All remote file operations for one server + working directory. */
export function useFileActions(serverId: string, cwd: string, navigate: (path: string) => void) {
  const qc = useQueryClient();

  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: [serverId, "files"] }), [qc, serverId]);

  return useMemo(() => {
    const attempt = async (errTitle: string, fn: () => Promise<unknown>, ok?: string) => {
      try {
        await fn();
        await refresh();
        if (ok) toast.ok(ok);
        return true;
      } catch (e) {
        toast.err(errTitle, errorMessage(e));
        return false;
      }
    };

    const upload = async (localPaths: string[], remoteDir = cwd) => {
      if (!localPaths.length) return;
      try {
        const ids = await transfersApi.upload(serverId, localPaths, remoteDir);
        toast.ok("Yükleme kuyruğa alındı", `${ids.length} dosya → ${remoteDir}`);
        useFiles.getState().setTransfersOpen(true);
        void qc.invalidateQueries({ queryKey: ["transfers"] });
      } catch (e) {
        toast.err("Yükleme başlatılamadı", errorMessage(e));
      }
    };

    const downloadTo = async (remotePaths: string[], localDir: string) => {
      try {
        const ids = await transfersApi.download(serverId, remotePaths, localDir);
        toast.ok("İndirme kuyruğa alındı", `${ids.length} dosya → ${localDir}`);
        useFiles.getState().setTransfersOpen(true);
        void qc.invalidateQueries({ queryKey: ["transfers"] });
      } catch (e) {
        toast.err("İndirme başlatılamadı", errorMessage(e));
      }
    };

    const download = async (entries: FileEntry[]) => {
      if (!entries.length) return;
      const dir = await openDialog({ directory: true, title: "İndirme konumu seçin" });
      if (dir)
        await downloadTo(
          entries.map((e) => e.path),
          dir,
        );
    };

    const pickUpload = async (folder: boolean) => {
      const picked = await openDialog({
        multiple: true,
        directory: folder,
        title: folder ? "Yüklenecek klasörler" : "Yüklenecek dosyalar",
      });
      if (picked) await upload(picked);
    };

    const openEntry = (e: FileEntry) => {
      if (isDirLike(e)) return navigate(e.path);
      if (looksText(e)) return void openInEditor(serverId, e.path);
      void download([e]);
    };

    const remove = async (entries: FileEntry[]) => {
      if (!entries.length) return;
      const hasDir = entries.some(isDirLike);
      const names = entries.map((e) => e.name);
      const ok = await confirm({
        title: entries.length === 1 ? `"${names[0]}" silinsin mi?` : `${entries.length} öğe silinsin mi?`,
        body: `${hasDir ? "Dizinler içerikleriyle birlikte kalıcı olarak silinir. " : ""}Bu işlem geri alınamaz.\n${names.slice(0, 8).join("\n")}${names.length > 8 ? "\n…" : ""}`,
        confirmLabel: "Sil",
        danger: true,
        typeToConfirm: hasDir ? (entries.length === 1 ? names[0] : "sil") : undefined,
      });
      if (ok)
        await attempt(
          "Silinemedi",
          () =>
            filesApi.remove(
              serverId,
              entries.map((e) => e.path),
            ),
          entries.length === 1 ? "Silindi" : `${entries.length} öğe silindi`,
        );
    };

    const extract = (e: FileEntry) =>
      attempt(
        "Arşiv açılamadı",
        () => filesApi.extract(serverId, e.path, parentRemote(e.path)),
        `${e.name} açıldı`,
      );

    const dirSize = async (e: FileEntry) => {
      toast.info("Boyut hesaplanıyor…", e.path);
      try {
        toast.ok(`${e.name}: ${bytes(await filesApi.dirSize(serverId, e.path))}`, e.path);
      } catch (err) {
        toast.err("Boyut hesaplanamadı", errorMessage(err));
      }
    };

    const copyPath = async (e: FileEntry) => {
      try {
        await navigator.clipboard.writeText(e.path);
        toast.ok("Yol kopyalandı", e.path);
      } catch (err) {
        toast.err("Panoya kopyalanamadı", errorMessage(err));
      }
    };

    const askAi = async (e: FileEntry) => {
      const meta = `Yol: ${e.path}\nTür: ${e.kind}\nBoyut: ${bytes(e.size)}\nİzinler: ${e.permissions} (${octal(e.mode)})\nDeğiştirilme: ${unixTime(e.mtime)}`;
      let content = meta;
      if (!isDirLike(e) && looksText(e) && e.size <= 1024 * 1024) {
        try {
          const f = await filesApi.read(serverId, e.path);
          if (!f.binary)
            content = `${meta}\n\n${f.content.slice(0, 30_000)}${f.content.length > 30_000 ? "\n… (kısaltıldı)" : ""}`;
        } catch {
          /* fall back to metadata only */
        }
      }
      useAi.getState().setAttachment({
        label: e.path,
        content,
        source: { kind: isDirLike(e) ? "dir" : "file", serverId, path: e.path },
      });
      useUi.getState().setAiOpen(true);
    };

    return {
      refresh,
      attempt,
      upload,
      downloadTo,
      download,
      pickUpload,
      openEntry,
      remove,
      extract,
      dirSize,
      copyPath,
      askAi,
    };
  }, [serverId, cwd, navigate, refresh, qc]);
}

export type FileActions = ReturnType<typeof useFileActions>;
