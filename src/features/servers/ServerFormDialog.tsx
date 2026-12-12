import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { open as openFile } from "@tauri-apps/plugin-dialog";
import { CheckCircle2, FileKey, FolderInput, Trash2 } from "lucide-react";
import { Button, Dialog, FormRow, Input, Select, Switch } from "@/components/ui";
import { AppError, errorMessage } from "@/lib/ipc";
import { settingsApi } from "@/services/general";
import { serversApi } from "@/services/servers";
import { useServers } from "@/stores/servers";
import { confirm } from "@/stores/confirm";
import { toast } from "@/stores/toast";
import type { AiMode, AuthType, ImportedHost, ServerInput, ServerProfile } from "@/types";
import { useHostKey } from "./hostKey";
import { useServerDialog } from "./serverDialog";

export const EMPTY_SERVER: ServerInput = {
  name: "",
  host: "",
  port: 22,
  username: "root",
  authType: "key",
  keyPath: "",
  groupName: null,
  tags: [],
  favorite: false,
  environment: null,
  aiMode: "ask",
  autoReconnect: true,
  secret: undefined,
};

function fromProfile(p: ServerProfile): ServerInput {
  return {
    name: p.name,
    host: p.host,
    port: p.port,
    username: p.username,
    authType: p.authType,
    keyPath: p.keyPath,
    groupName: p.groupName,
    tags: p.tags,
    favorite: p.favorite,
    environment: p.environment,
    aiMode: p.aiMode,
    autoReconnect: p.autoReconnect,
    secret: undefined,
  };
}

/** Test a configuration, prompting for host key trust when needed. */
export async function testServer(input: ServerInput, existingId?: string): Promise<number> {
  for (let i = 0; i < 2; i++) {
    try {
      return await serversApi.test(input, existingId);
    } catch (e) {
      if (e instanceof AppError && (e.kind === "hostKeyUnknown" || e.kind === "hostKeyMismatch") && e.data) {
        const ok = await useHostKey.getState().ask(e.data, e.kind === "hostKeyMismatch");
        if (!ok) throw new Error("Ana makine anahtarı onaylanmadı", { cause: e });
        await serversApi.trustHostKey(e.data);
        continue;
      }
      throw e;
    }
  }
  throw new Error("Bağlantı testi tamamlanamadı");
}

/** Fill a form from an imported ~/.ssh/config host. Without an IdentityFile the key path is
 *  left empty so the default ~/.ssh identities are tried, as OpenSSH does. */
export function applyImport(form: ServerInput, h: ImportedHost): ServerInput {
  return {
    ...form,
    name: h.alias,
    host: h.host,
    port: h.port,
    username: h.user ?? form.username,
    authType: "key",
    keyPath: h.identityFile ?? "",
  };
}

export function ImportList({ hosts, onPick }: { hosts: ImportedHost[]; onPick: (h: ImportedHost) => void }) {
  return (
    <div className="card mb-4 !p-2">
      {hosts.length === 0 && <div className="p-2 text-t3">~/.ssh/config içinde ana makine bulunamadı.</div>}
      {hosts.map((h) => (
        <button key={h.alias} className="row w-full !m-0" onClick={() => onPick(h)}>
          <span>{h.alias}</span>
          <span className="t mono">
            {h.user ? `${h.user}@` : ""}
            {h.host}:{h.port}
          </span>
        </button>
      ))}
    </div>
  );
}

export async function loadSshConfig(): Promise<ImportedHost[] | null> {
  try {
    return await serversApi.importPreview();
  } catch (e) {
    toast.err("~/.ssh/config okunamadı", errorMessage(e));
    return null;
  }
}

export function ServerFields({
  value,
  onChange,
  editing,
}: {
  value: ServerInput;
  onChange: (v: ServerInput) => void;
  editing?: ServerProfile | null;
}) {
  const set = <K extends keyof ServerInput>(k: K, v: ServerInput[K]) => onChange({ ...value, [k]: v });
  const pickKey = async () => {
    const f = await openFile({ multiple: false, directory: false, title: "Özel anahtar dosyası seçin" });
    if (typeof f === "string") set("keyPath", f);
  };
  return (
    <>
      <div className="grid grid-cols-[1fr_120px] gap-3">
        <FormRow label="Ad">
          <Input
            autoFocus
            value={value.name}
            placeholder="prod-web-01"
            onChange={(e) => set("name", e.target.value)}
          />
        </FormRow>
        <FormRow label="Ortam">
          <Select
            value={value.environment ?? ""}
            onChange={(e) => set("environment", e.target.value || null)}
          >
            <option value="">—</option>
            <option value="production">Üretim</option>
            <option value="staging">Hazırlık</option>
            <option value="development">Geliştirme</option>
          </Select>
        </FormRow>
      </div>
      <div className="grid grid-cols-[1fr_90px] gap-3">
        <FormRow label="Ana makine">
          <Input
            className="mono"
            value={value.host}
            placeholder="203.0.113.10"
            onChange={(e) => set("host", e.target.value)}
          />
        </FormRow>
        <FormRow label="Port">
          <Input
            className="mono"
            type="number"
            min={1}
            max={65535}
            value={value.port}
            onChange={(e) => set("port", Number(e.target.value) || 22)}
          />
        </FormRow>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FormRow label="Kullanıcı">
          <Input className="mono" value={value.username} onChange={(e) => set("username", e.target.value)} />
        </FormRow>
        <FormRow label="Kimlik doğrulama">
          <Select value={value.authType} onChange={(e) => set("authType", e.target.value as AuthType)}>
            <option value="key">Özel anahtar</option>
            <option value="password">Parola</option>
            <option value="agent">SSH ajanı</option>
          </Select>
        </FormRow>
      </div>
      {value.authType === "key" && (
        <FormRow label="Özel anahtar dosyası">
          <div className="flex gap-2">
            <Input
              className="mono"
              value={value.keyPath ?? ""}
              placeholder="boş: ~/.ssh/id_ed25519, id_ecdsa, id_rsa denenir"
              onChange={(e) => set("keyPath", e.target.value)}
            />
            <Button icon={<FileKey />} onClick={pickKey}>
              Seç
            </Button>
          </div>
        </FormRow>
      )}
      {value.authType !== "agent" && (
        <FormRow
          label={value.authType === "password" ? "Parola" : "Anahtar parolası (varsa)"}
          hint={
            editing?.hasSecret && value.secret === undefined
              ? "kayıtlı · değiştirmek için yazın"
              : "işletim sistemi kimlik deposunda saklanır"
          }
        >
          <Input
            type="password"
            value={value.secret ?? ""}
            placeholder={editing?.hasSecret ? "••••••••" : ""}
            onChange={(e) => set("secret", e.target.value)}
          />
        </FormRow>
      )}
      <div className="grid grid-cols-2 gap-3">
        <FormRow label="Grup">
          <Input
            value={value.groupName ?? ""}
            placeholder="Web"
            onChange={(e) => set("groupName", e.target.value || null)}
          />
        </FormRow>
        <FormRow label="DUI AI izin kipi">
          <Select value={value.aiMode ?? "ask"} onChange={(e) => set("aiMode", e.target.value as AiMode)}>
            <option value="ask">Her işlemden önce sor</option>
            <option value="smart">Akıllı onay</option>
            <option value="auto">Güven skoruyla otomatik</option>
            <option value="manual">Elle yürütme</option>
          </Select>
        </FormRow>
      </div>
      <div className="flex items-center justify-between rounded-[10px] border border-ln px-3 py-2">
        <div>
          <div>Otomatik yeniden bağlan</div>
          <div className="text-[12px] text-t3">Bağlantı koparsa artan aralıklarla yeniden dener</div>
        </div>
        <Switch
          label="Otomatik yeniden bağlan"
          checked={value.autoReconnect ?? true}
          onCheckedChange={(v) => set("autoReconnect", v)}
        />
      </div>
    </>
  );
}

export function ServerFormDialog() {
  const { open, editing, close } = useServerDialog();
  const qc = useQueryClient();
  const setActive = useServers((s) => s.setActive);
  const [form, setForm] = useState<ServerInput>(EMPTY_SERVER);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tested, setTested] = useState<number | null>(null);
  const [imports, setImports] = useState<ImportedHost[] | null>(null);

  useEffect(() => {
    if (open) {
      setForm(editing ? fromProfile(editing) : EMPTY_SERVER);
      if (!editing) {
        settingsApi
          .all()
          .then((st) => {
            const mode = st["ai.defaultMode"];
            if (mode === "ask" || mode === "smart" || mode === "manual")
              setForm((f) => ({ ...f, aiMode: mode }));
          })
          .catch(() => undefined);
      }
      setTested(null);
      setImports(null);
    }
  }, [open, editing]);

  const test = async () => {
    setTesting(true);
    setTested(null);
    try {
      setTested(await testServer(form, editing?.id));
    } catch (e) {
      toast.err("Bağlantı testi başarısız", errorMessage(e));
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = editing ? await serversApi.update(editing.id, form) : await serversApi.create(form);
      await qc.invalidateQueries({ queryKey: ["servers"] });
      if (!editing) setActive(saved.id);
      toast.ok(editing ? "Sunucu güncellendi" : "Sunucu eklendi", saved.name);
      close();
    } catch (e) {
      toast.err("Kaydedilemedi", errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    const ok = await confirm({
      title: "Sunucu silinsin mi?",
      body: `${editing.name} profili, kayıtlı kimlik bilgileri, tünelleri ve dağıtım tanımları silinecek. Sunucunun kendisi etkilenmez.`,
      confirmLabel: "Sil",
      danger: true,
    });
    if (!ok) return;
    try {
      await serversApi.remove(editing.id);
      await qc.invalidateQueries({ queryKey: ["servers"] });
      if (useServers.getState().activeId === editing.id) setActive(null);
      close();
    } catch (e) {
      toast.err("Silinemedi", errorMessage(e));
    }
  };

  const loadImports = async () => setImports(await loadSshConfig());

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      width={560}
      title={editing ? `${editing.name} · Düzenle` : "Sunucu ekle"}
      description="Kimlik bilgileri SQLite'ta değil, işletim sisteminin güvenli kimlik deposunda tutulur."
      footer={
        <>
          {editing && (
            <Button variant="danger" icon={<Trash2 />} onClick={remove} className="mr-auto">
              Sil
            </Button>
          )}
          {!editing && (
            <Button icon={<FolderInput />} onClick={loadImports} className="mr-auto">
              SSH config'den al
            </Button>
          )}
          <Button
            onClick={test}
            loading={testing}
            icon={tested != null ? <CheckCircle2 className="text-ok" /> : undefined}
          >
            {tested != null ? `${tested} ms` : "Bağlantıyı test et"}
          </Button>
          <Button
            variant="primary"
            onClick={save}
            loading={saving}
            disabled={!form.name || !form.host || !form.username}
          >
            Kaydet
          </Button>
        </>
      }
    >
      {imports && (
        <ImportList
          hosts={imports}
          onPick={(h) => {
            setForm(applyImport(form, h));
            setImports(null);
          }}
        />
      )}
      <ServerFields
        value={form}
        onChange={(v) => {
          setForm(v);
          setTested(null);
        }}
        editing={editing}
      />
    </Dialog>
  );
}
