import { useState } from "react";
import { Button, Dialog, FormRow, Input, Select } from "@/components/ui";
import { openInEditor } from "@/features/editor/editorStore";
import { filesApi } from "@/services/files";
import type { ArchiveFormat } from "@/types";
import type { FileDialog } from "./filesStore";
import { joinRemote, parentRemote } from "./fileUtils";
import type { FileActions } from "./useFileActions";

export interface DialogProps<K extends FileDialog["kind"]> {
  d: Extract<FileDialog, { kind: K }>;
  serverId: string;
  cwd: string;
  actions: FileActions;
  onClose: () => void;
}

const NAME_META = {
  mkdir: { title: "Yeni klasör", label: "Klasör adı", ok: "Oluştur" },
  touch: { title: "Yeni dosya", label: "Dosya adı", ok: "Oluştur" },
  rename: { title: "Yeniden adlandır", label: "Yeni ad", ok: "Yeniden adlandır" },
  symlink: { title: "Sembolik bağlantı oluştur", label: "Bağlantı adı (geçerli dizinde)", ok: "Oluştur" },
} as const;

export function NameDialog({ d, serverId, cwd, actions, onClose }: DialogProps<"name">) {
  const meta = NAME_META[d.mode];
  const initial =
    d.mode === "rename"
      ? (d.entry?.name ?? "")
      : d.mode === "symlink"
        ? `${d.entry?.name ?? "bağlantı"}-link`
        : "";
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const valid =
    name.trim() !== "" && name !== "." && name !== ".." && (d.mode !== "rename" || !name.includes("/"));

  const submit = async () => {
    const n = name.trim();
    if (!valid) return;
    setBusy(true);
    let ok = false;
    if (d.mode === "mkdir")
      ok = await actions.attempt(
        "Klasör oluşturulamadı",
        () => filesApi.mkdir(serverId, joinRemote(cwd, n)),
        "Klasör oluşturuldu",
      );
    if (d.mode === "touch") {
      const path = joinRemote(cwd, n);
      ok = await actions.attempt(
        "Dosya oluşturulamadı",
        () => filesApi.write(serverId, { path, content: "", expectedSha256: null, createOnly: true }),
        "Dosya oluşturuldu",
      );
      if (ok) void openInEditor(serverId, path);
    }
    if (d.mode === "rename" && d.entry) {
      const from = d.entry.path;
      ok = await actions.attempt(
        "Yeniden adlandırılamadı",
        () => filesApi.rename(serverId, from, joinRemote(parentRemote(from), n)),
        "Yeniden adlandırıldı",
      );
    }
    if (d.mode === "symlink" && d.entry) {
      const target = d.entry.path;
      ok = await actions.attempt(
        "Bağlantı oluşturulamadı",
        () => filesApi.symlink(serverId, target, joinRemote(cwd, n)),
        "Bağlantı oluşturuldu",
      );
    }
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={meta.title}
      description={
        d.mode === "symlink" ? `Hedef: ${d.entry?.path}` : d.mode === "rename" ? d.entry?.path : cwd
      }
      footer={
        <>
          <Button onClick={onClose}>İptal</Button>
          <Button variant="primary" loading={busy} disabled={!valid} onClick={submit}>
            {meta.ok}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <FormRow label={meta.label}>
          <Input
            autoFocus
            className="mono"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
        </FormRow>
      </form>
    </Dialog>
  );
}

export function MoveCopyDialog({ d, serverId, cwd, actions, onClose }: DialogProps<"moveCopy">) {
  const [dest, setDest] = useState(cwd);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const paths = d.entries.map((e) => e.path);
    const ok = await actions.attempt(
      d.copy ? "Kopyalanamadı" : "Taşınamadı",
      () => filesApi.moveCopy(serverId, paths, dest.trim(), d.copy),
      d.copy ? "Kopyalandı" : "Taşındı",
    );
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={d.copy ? `${d.entries.length} öğeyi kopyala` : `${d.entries.length} öğeyi taşı`}
      description="Hedefte aynı adlı öğeler varsa üzerine yazılmaz."
      footer={
        <>
          <Button onClick={onClose}>İptal</Button>
          <Button variant="primary" loading={busy} disabled={!dest.trim().startsWith("/")} onClick={submit}>
            {d.copy ? "Kopyala" : "Taşı"}
          </Button>
        </>
      }
    >
      <FormRow label="Hedef dizin">
        <Input
          autoFocus
          className="mono"
          value={dest}
          onChange={(e) => setDest(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void submit()}
        />
      </FormRow>
      <div className="mono max-h-24 overflow-auto text-[12px] text-t3">
        {d.entries.map((e) => (
          <div key={e.path}>{e.name}</div>
        ))}
      </div>
    </Dialog>
  );
}

const EXT: Record<ArchiveFormat, string> = { zip: ".zip", tarGz: ".tar.gz", tar: ".tar" };
const stripExt = (n: string) => n.replace(/\.(zip|tar\.gz|tar)$/i, "");

export function CompressDialog({ d, serverId, cwd, actions, onClose }: DialogProps<"compress">) {
  const base = d.entries.length === 1 ? d.entries[0].name : "arsiv";
  const [format, setFormat] = useState<ArchiveFormat>("tarGz");
  const [name, setName] = useState(`${base}${EXT.tarGz}`);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const paths = d.entries.map((e) => e.path);
    const ok = await actions.attempt(
      "Arşiv oluşturulamadı",
      () => filesApi.compress(serverId, paths, joinRemote(cwd, name.trim()), format),
      `${name} oluşturuldu`,
    );
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Sıkıştır"
      description={`${d.entries.length} öğe · ${cwd}`}
      footer={
        <>
          <Button onClick={onClose}>İptal</Button>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={submit}>
            Sıkıştır
          </Button>
        </>
      }
    >
      <FormRow label="Biçim">
        <Select
          value={format}
          onChange={(e) => {
            const f = e.target.value as ArchiveFormat;
            setFormat(f);
            setName(`${stripExt(name)}${EXT[f]}`);
          }}
        >
          <option value="tarGz">tar.gz</option>
          <option value="zip">zip</option>
          <option value="tar">tar</option>
        </Select>
      </FormRow>
      <FormRow label="Arşiv adı">
        <Input className="mono" value={name} onChange={(e) => setName(e.target.value)} />
      </FormRow>
    </Dialog>
  );
}
