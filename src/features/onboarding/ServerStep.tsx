import { open as openFile } from "@tauri-apps/plugin-dialog";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileKey,
  KeyRound,
  Pencil,
  ServerCog,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, FormRow, Input, Select, Spinner, Switch } from "@/components/ui";
import { applyImport, testServer } from "@/features/servers/ServerFormDialog";
import { cn } from "@/lib/cn";
import { AppError, errorMessage } from "@/lib/ipc";
import { serversApi } from "@/services/servers";
import type { AuthType, ImportedHost, ServerInput } from "@/types";
import type { WizardState } from "./OnboardingWizard";
import { formatTarget, parseTarget } from "./target";

type Props = {
  st: WizardState;
  update: (p: Partial<WizardState>) => void;
  next: () => void;
};

type Problem = { title: string; hint: string };

/** Turn a connection error into a plain explanation plus what to try next. */
function explain(e: unknown, server: ServerInput): Problem {
  const msg = errorMessage(e);
  const kind = e instanceof AppError ? e.kind : "";
  if (kind === "authFailed") {
    if (server.authType === "key")
      return {
        title: "Sunucu anahtarı kabul etmedi",
        hint: server.keyPath
          ? "Seçilen anahtar bu sunucuda tanımlı olmayabilir. Başka bir anahtar seçin ya da alanı boş bırakıp ~/.ssh içindeki anahtarları deneyin."
          : "~/.ssh içindeki anahtarların hiçbiri kabul edilmedi. Doğru anahtar dosyasını seçin ya da parola ile deneyin.",
      };
    if (server.authType === "password") return { title: "Kullanıcı adı veya parola hatalı", hint: msg };
    return { title: "SSH ajanındaki anahtarlar kabul edilmedi", hint: msg };
  }
  if (kind === "timeout")
    return {
      title: "Sunucuya ulaşılamadı",
      hint: "Adresi ve portu kontrol edin. Güvenlik duvarı SSH portunu engelliyor olabilir.",
    };
  if (/refused|reddedildi|10061/i.test(msg))
    return { title: "Bağlantı reddedildi", hint: "Bu portta SSH sunucusu çalışmıyor olabilir." };
  if (/resolve|dns|host not found|bilinmeyen|11001/i.test(msg))
    return { title: "Sunucu adı çözümlenemedi", hint: "Adresi kontrol edin." };
  if (/onaylanmadı/.test(msg)) return { title: "Ana makine anahtarı onaylanmadı", hint: msg };
  return { title: "Bağlanılamadı", hint: msg };
}

export function ServerStep({ st, update, next }: Props) {
  const [hosts, setHosts] = useState<ImportedHost[] | null>(null);
  const [view, setView] = useState<"pick" | "form">("form");
  const [editing, setEditing] = useState(!st.saved);
  const [target, setTarget] = useState(() =>
    st.server.host ? formatTarget(st.server.username, st.server.host, st.server.port) : "",
  );
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // alias or "form" while connecting
  const [problem, setProblem] = useState<Problem | null>(null);
  const targetRef = useRef<HTMLInputElement>(null);
  const server = st.server;
  const set = (p: Partial<ServerInput>) => update({ server: { ...server, ...p } });

  // Offer hosts from ~/.ssh/config up front: one click instead of typing.
  useEffect(() => {
    serversApi
      .importPreview()
      .then((h) => {
        setHosts(h);
        if (h.length > 0 && !st.server.host) setView("pick");
      })
      .catch(() => setHosts([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (view === "form" && editing) targetRef.current?.focus();
  }, [view, editing]);

  const onTarget = (v: string) => {
    setTarget(v);
    setProblem(null);
    const t = parseTarget(v);
    if (t) set({ host: t.host, port: t.port ?? 22, ...(t.username ? { username: t.username } : {}) });
    else set({ host: "" });
  };

  /** Test (with host-key prompt), save, then move on. Nothing is saved if the test fails. */
  const connect = async (input: ServerInput, who: string) => {
    const final: ServerInput = { ...input, name: input.name.trim() || input.host };
    setBusy(who);
    setProblem(null);
    try {
      const latency = await testServer(final, st.saved?.id);
      const saved = st.saved ? await serversApi.update(st.saved.id, final) : await serversApi.create(final);
      update({ server: final, saved, latency });
      setEditing(false);
      next();
    } catch (e) {
      update({ server: final });
      setTarget(formatTarget(final.username, final.host, final.port));
      setProblem(explain(e, final));
      setView("form");
    } finally {
      setBusy(null);
    }
  };

  const pick = (h: ImportedHost) => void connect(applyImport({ ...server, name: "" }, h), h.alias);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canSubmit) void connect(server, "form");
  };

  const pickKey = async () => {
    const f = await openFile({ multiple: false, directory: false, title: "Özel anahtar dosyası seçin" });
    if (typeof f === "string") set({ keyPath: f });
  };

  const canSubmit =
    !!server.host &&
    !!server.username &&
    (server.authType !== "password" || !!server.secret || !!st.saved?.hasSecret);

  // Already connected: show the result instead of the form.
  if (st.saved && !editing) {
    return (
      <>
        <h1 className="title">Sunucu bağlandı</h1>
        <p className="sub mb-5">Diğer sunucuları daha sonra kenar çubuğundan ekleyebilirsiniz.</p>
        <div className="card flex items-center gap-3 !p-4">
          <CheckCircle2 className="!size-5 shrink-0 text-ok" />
          <div className="min-w-0 flex-1">
            <div className="font-medium">{st.saved.name}</div>
            <div className="mono truncate text-[12px] text-t3">
              {formatTarget(st.saved.username, st.saved.host, st.saved.port)}
              {st.latency != null && ` · ${st.latency} ms`}
            </div>
          </div>
          <Button icon={<Pencil />} onClick={() => setEditing(true)}>
            Değiştir
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className="title">Sunucunuza bağlanın</h1>
      <p className="sub mb-5">
        {view === "pick"
          ? "SSH yapılandırmanızda bunları bulduk. Birini seçin, bağlantıyı biz deneriz."
          : "Adresi yazın; bağlantı denenir ve başarılı olursa kaydedilir."}
      </p>

      {view === "pick" && hosts && (
        <>
          <div className="flex flex-col gap-1.5">
            {hosts.map((h) => (
              <button
                key={h.alias}
                type="button"
                disabled={busy != null}
                onClick={() => pick(h)}
                className="card hov flex items-center gap-3 !px-3.5 !py-2.5 text-left disabled:opacity-60"
              >
                <ServerCog className="!size-4 shrink-0 text-t3" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{h.alias}</div>
                  <div className="mono truncate text-[12px] text-t3">
                    {formatTarget(h.user ?? "", h.host, h.port)}
                    {h.identityFile ? ` · ${h.identityFile}` : ""}
                  </div>
                </div>
                {busy === h.alias ? <Spinner /> : <ArrowRight className="!size-4 text-t3" />}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="mt-3 text-[13px] text-t3 hover:text-t1"
            onClick={() => setView("form")}
          >
            Listede yok mu? Adresi elle girin
          </button>
        </>
      )}

      {view === "form" && (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <FormRow label="Adres" hint="kullanıcı@sunucu:port · bir ssh komutu da yapıştırabilirsiniz">
            <Input
              ref={targetRef}
              className="mono"
              value={target}
              placeholder="root@203.0.113.10"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => onTarget(e.target.value)}
              aria-invalid={!!target && !server.host}
            />
          </FormRow>

          <div>
            <div className="tabs mb-3 !px-0" role="radiogroup" aria-label="Kimlik doğrulama">
              {(
                [
                  ["key", "Anahtar"],
                  ["password", "Parola"],
                  ["agent", "SSH ajanı"],
                ] as [AuthType, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={server.authType === id}
                  className={cn("tab", server.authType === id && "on")}
                  onClick={() => {
                    set({ authType: id, secret: undefined });
                    setProblem(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {server.authType === "key" && (
              <div className="grid grid-cols-[1fr_200px] gap-3">
                <FormRow label="Anahtar dosyası" hint="boş bırakılırsa ~/.ssh içindekiler denenir">
                  <div className="flex gap-2">
                    <Input
                      className="mono"
                      value={server.keyPath ?? ""}
                      placeholder="otomatik"
                      onChange={(e) => set({ keyPath: e.target.value })}
                    />
                    <Button type="button" icon={<FileKey />} onClick={pickKey} aria-label="Anahtar seç" />
                  </div>
                </FormRow>
                <FormRow label="Anahtar parolası" hint="varsa">
                  <Input
                    type="password"
                    value={server.secret ?? ""}
                    onChange={(e) => set({ secret: e.target.value })}
                  />
                </FormRow>
              </div>
            )}
            {server.authType === "password" && (
              <FormRow label="Parola" hint="işletim sisteminin kimlik deposunda saklanır">
                <Input
                  type="password"
                  value={server.secret ?? ""}
                  placeholder={st.saved?.hasSecret ? "••••••••" : ""}
                  onChange={(e) => set({ secret: e.target.value })}
                />
              </FormRow>
            )}
            {server.authType === "agent" && (
              <p className="text-[12px] text-t3">
                Windows OpenSSH ajanı veya Pageant’taki anahtarlar kullanılır.
              </p>
            )}
          </div>

          <div>
            <button
              type="button"
              className="flex items-center gap-1 text-[13px] text-t3 hover:text-t1"
              aria-expanded={advanced}
              onClick={() => setAdvanced((a) => !a)}
            >
              <ChevronDown className={cn("!size-3.5 transition-transform", !advanced && "-rotate-90")} />
              Gelişmiş
            </button>
            {advanced && (
              <div className="mt-3 flex flex-col gap-3">
                <div className="grid grid-cols-[1fr_160px] gap-3">
                  <FormRow label="Görünen ad">
                    <Input
                      value={server.name}
                      placeholder={server.host || "prod-web-01"}
                      onChange={(e) => set({ name: e.target.value })}
                    />
                  </FormRow>
                  <FormRow label="Ortam">
                    <Select
                      value={server.environment ?? ""}
                      onChange={(e) => set({ environment: e.target.value || null })}
                    >
                      <option value="">—</option>
                      <option value="production">Üretim</option>
                      <option value="staging">Hazırlık</option>
                      <option value="development">Geliştirme</option>
                    </Select>
                  </FormRow>
                </div>
                <div className="flex items-center justify-between rounded-[10px] border border-ln px-3 py-2">
                  <div>
                    <div>Otomatik yeniden bağlan</div>
                    <div className="text-[12px] text-t3">
                      Bağlantı koparsa artan aralıklarla yeniden dener
                    </div>
                  </div>
                  <Switch
                    label="Otomatik yeniden bağlan"
                    checked={server.autoReconnect ?? true}
                    onCheckedChange={(v) => set({ autoReconnect: v })}
                  />
                </div>
              </div>
            )}
          </div>

          {problem && (
            <div role="alert" className="flex gap-2.5 rounded-[10px] border border-err/40 bg-err/10 p-3">
              <TriangleAlert className="!size-4 mt-0.5 shrink-0 text-err" />
              <div>
                <div className="font-medium">{problem.title}</div>
                <div className="mt-0.5 text-[12px] text-t2">{problem.hint}</div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <Button
              type="submit"
              variant="primary"
              icon={<KeyRound />}
              loading={busy === "form"}
              disabled={!canSubmit || busy != null}
            >
              Bağlan ve devam et
            </Button>
            {hosts && hosts.length > 0 && (
              <button
                type="button"
                className="text-[13px] text-t3 hover:text-t1"
                onClick={() => {
                  setProblem(null);
                  setView("pick");
                }}
              >
                SSH config listesine dön
              </button>
            )}
            {st.saved && (
              <button
                type="button"
                className="ml-auto text-[13px] text-t3 hover:text-t1"
                onClick={() => setEditing(false)}
              >
                Vazgeç
              </button>
            )}
          </div>
        </form>
      )}
    </>
  );
}
