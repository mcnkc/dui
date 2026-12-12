import { useQueryClient } from "@tanstack/react-query";
import { GitBranch } from "lucide-react";
import { useState } from "react";
import { Button, Dialog, FormRow, Input, Select } from "@/components/ui";
import { errorMessage } from "@/lib/ipc";
import { deployApi } from "@/services/deploy";
import { toast } from "@/stores/toast";
import type { Deployment } from "@/types";
import { ENV_KEY_RE, EnvEditor, envRow, type EnvRow } from "./EnvEditor";

const URL_RE = /^(https?:\/\/|ssh:\/\/|git@)\S+$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
const PM2_RE = /^[A-Za-z0-9._-]+$/;

interface Fields {
  name: string;
  repoUrl: string;
  branch: string;
  directory: string;
  installCmd: string;
  buildCmd: string;
  pm2Name: string;
  healthUrl: string;
  keepReleases: string;
}

/** Absolute path without empty, "." or ".." segments (trailing slashes are stripped on save). */
function normalizedDir(dir: string) {
  const segs = dir.replace(/\/+$/, "").split("/").slice(1);
  return dir.startsWith("/") && segs.every((s) => s !== "" && s !== "." && s !== "..");
}

function validate(f: Fields, env: EnvRow[]): string | null {
  if (!f.name.trim()) return "Ad gerekli";
  if (!URL_RE.test(f.repoUrl.trim())) return "Depo adresi https://, ssh://, http:// veya git@ ile başlamalı";
  if (!BRANCH_RE.test(f.branch) || f.branch.startsWith("-")) return "Geçersiz dal adı";
  if (!f.directory.startsWith("/") || f.directory.trim() === "/")
    return "Dizin mutlak bir yol olmalı (ör. /srv/uygulama)";
  if (!normalizedDir(f.directory.trim())) return "Dizin //, /./ veya /../ içeremez";
  if (f.pm2Name && !PM2_RE.test(f.pm2Name)) return "PM2 adı yalnızca harf, rakam, . _ - içerebilir";
  if (f.healthUrl && !/^https?:\/\/\S+$/.test(f.healthUrl))
    return "Sağlık kontrolü adresi http(s):// ile başlamalı";
  const n = Number(f.keepReleases);
  if (!Number.isInteger(n) || n < 1 || n > 50) return "Saklanacak sürüm sayısı 1–50 olmalı";
  const keys = env.filter((r) => r.key || r.value).map((r) => r.key);
  if (keys.some((k) => !ENV_KEY_RE.test(k)))
    return "Ortam değişkeni adları yalnızca harf, rakam ve _ içerebilir";
  if (new Set(keys).size !== keys.length) return "Yinelenen ortam değişkeni adı";
  return null;
}

export function DeploymentForm({
  serverId,
  initial,
  onClose,
  onSaved,
}: {
  serverId: string;
  initial: Deployment | null;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState<Fields>({
    name: initial?.name ?? "",
    repoUrl: initial?.repoUrl ?? "",
    branch: initial?.branch ?? "main",
    directory: initial?.directory ?? "",
    installCmd: initial ? (initial.installCmd ?? "") : "npm ci",
    buildCmd: initial ? (initial.buildCmd ?? "") : "npm run build",
    pm2Name: initial?.pm2Name ?? "",
    healthUrl: initial?.healthUrl ?? "",
    keepReleases: String(initial?.keepReleases ?? 3),
  });
  const [env, setEnv] = useState<EnvRow[]>(() =>
    Object.entries(initial?.env ?? {}).map(([k, v]) => envRow(k, v)),
  );
  const [branches, setBranches] = useState<string[] | null>(null);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof Fields) => (e: { target: { value: string } }) =>
    setF((s) => ({ ...s, [k]: e.target.value }));
  const err = validate(f, env);
  // Layout is fixed at creation: new deployments use releases, legacy ones stay in place.
  const layout = initial?.layout ?? "releases";

  const fetchBranches = async () => {
    setLoadingBranches(true);
    try {
      const list = await deployApi.branches(serverId, f.repoUrl.trim());
      setBranches(list);
      if (list.length && !list.includes(f.branch))
        setF((s) => ({ ...s, branch: list.includes("main") ? "main" : list[0] }));
      if (!list.length) toast.warn("Dal bulunamadı", "Depo boş olabilir veya erişim yok.");
    } catch (e) {
      toast.err("Dallar getirilemedi", errorMessage(e));
    } finally {
      setLoadingBranches(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const id = await deployApi.save({
        id: initial?.id ?? "",
        serverId,
        name: f.name.trim(),
        repoUrl: f.repoUrl.trim(),
        branch: f.branch,
        directory: f.directory.trim().replace(/\/+$/, ""),
        installCmd: f.installCmd.trim() || null,
        buildCmd: f.buildCmd.trim() || null,
        pm2Name: f.pm2Name.trim() || null,
        env: Object.fromEntries(env.filter((r) => r.key).map((r) => [r.key, r.value])),
        healthUrl: f.healthUrl.trim() || null,
        keepReleases: Number(f.keepReleases),
        layout,
        createdAt: initial?.createdAt ?? "",
        updatedAt: "",
      });
      await qc.invalidateQueries({ queryKey: [serverId, "deployments"] });
      toast.ok(initial ? "Dağıtım güncellendi" : "Dağıtım oluşturuldu", f.name);
      onSaved(id);
    } catch (e) {
      toast.err("Kaydedilemedi", errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={initial ? `${initial.name} düzenle` : "Yeni dağıtım"}
      description="Git deposunu sunucuda çeker, derler ve PM2 ile yayınlar."
      width={640}
      footer={
        <>
          {err && <span className="mr-auto self-center text-[12px] text-err">{err}</span>}
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" disabled={!!err} loading={saving} onClick={save}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-3">
        <FormRow label="Ad">
          <Input value={f.name} onChange={set("name")} placeholder="api" autoFocus />
        </FormRow>
        <FormRow label="Dizin">
          <Input className="mono" value={f.directory} onChange={set("directory")} placeholder="/srv/api" />
        </FormRow>
      </div>
      <FormRow label="Düzen">
        {layout === "releases" ? (
          <div className="text-[12px] text-t2">
            Sürümler: her dağıtım <span className="mono">{"<dizin>"}/releases/</span> altında yeni bir dizine
            alınır ve derlenir; <span className="mono">current</span> bağlantısı atomik olarak yeni sürüme
            geçirilir. <span className="mono">shared/</span> içindeki dosyalar (ör. .env) her sürüme bağlanır.
            PM2 <span className="mono">{"<dizin>"}/current</span> üzerinden çalışır.
          </div>
        ) : (
          <div className="text-[12px] text-t2">
            Yerinde (eski düzen): dizin tek bir git kopyasıdır ve yerinde güncellenir. Bu dağıtım otomatik
            olarak sürüm düzenine dönüştürülmez; geçiş için yeni bir dizinle yeni bir dağıtım oluşturun.
          </div>
        )}
      </FormRow>
      <FormRow label="Depo adresi">
        <Input
          className="mono"
          value={f.repoUrl}
          onChange={set("repoUrl")}
          placeholder="git@github.com:kurum/api.git"
        />
      </FormRow>
      <FormRow
        label="Dal"
        hint={branches ? `${branches.length} dal bulundu` : "sunucu üzerinden git ls-remote"}
      >
        <div className="flex gap-2">
          {branches && branches.length > 0 ? (
            <Select className="mono" value={f.branch} onChange={set("branch")}>
              {branches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </Select>
          ) : (
            <Input className="mono" value={f.branch} onChange={set("branch")} placeholder="main" />
          )}
          <Button
            icon={<GitBranch />}
            loading={loadingBranches}
            disabled={!URL_RE.test(f.repoUrl.trim())}
            onClick={fetchBranches}
          >
            Dalları getir
          </Button>
        </div>
      </FormRow>
      <div className="grid grid-cols-2 gap-x-3">
        <FormRow label="Kurulum komutu" hint="boş = atla">
          <Input className="mono" value={f.installCmd} onChange={set("installCmd")} placeholder="npm ci" />
        </FormRow>
        <FormRow label="Derleme komutu" hint="boş = atla">
          <Input className="mono" value={f.buildCmd} onChange={set("buildCmd")} placeholder="npm run build" />
        </FormRow>
        <FormRow label="PM2 uygulama adı" hint="boş = atla">
          <Input className="mono" value={f.pm2Name} onChange={set("pm2Name")} placeholder="api" />
        </FormRow>
        <FormRow
          label="Saklanacak sürüm"
          hint={
            layout === "releases"
              ? "her başarılı dağıtımdan sonra en yeni bu kadar sürüm + etkin sürüm kalır, eskiler silinir"
              : "yerinde düzende kullanılmaz"
          }
        >
          <Input
            type="number"
            min={1}
            max={50}
            value={f.keepReleases}
            onChange={set("keepReleases")}
            disabled={layout !== "releases"}
          />
        </FormRow>
      </div>
      <FormRow label="Sağlık kontrolü adresi" hint="boş = atla">
        <Input
          className="mono"
          value={f.healthUrl}
          onChange={set("healthUrl")}
          placeholder="http://localhost:3000/health"
        />
      </FormRow>
      <FormRow
        label="Ortam değişkenleri"
        hint={
          layout === "releases"
            ? "shared/.env dosyasına yazılır (chmod 600)"
            : ".env dosyasına yazılır (chmod 600)"
        }
      >
        <EnvEditor rows={env} onChange={setEnv} />
      </FormRow>
    </Dialog>
  );
}
