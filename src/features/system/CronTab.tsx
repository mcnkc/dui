import { CalendarClock, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingRows,
  Select,
  Switch,
  Textarea,
} from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { systemApi } from "@/services/system";
import { confirm } from "@/stores/confirm";
import { describeSchedule, parseCron, serializeCron, validateCronText, type CronLine } from "./cron";
import { CronEntryDialog, type CronDraft } from "./CronEntryDialog";
import { Segmented, TableWrap, useAction, useInvalidate, useSystemInfo } from "./shared";

type Entry = Extract<CronLine, { kind: "entry" }>;

export function CronTab() {
  const { data: info } = useSystemInfo();
  const users = useServerQuery(["users"], systemApi.users, { staleTime: 60_000 });
  const [user, setUser] = useState("");
  const options = useMemo(
    () => (users.data?.[0] ?? []).filter((u) => (!u.system || u.uid === 0) && u.name !== info?.username),
    [users.data, info?.username],
  );
  return (
    <>
      <div className="toolbar">
        <span className="text-[12px] text-t3">Kullanıcı</span>
        <Select
          className="!h-7 w-56"
          value={user}
          onChange={(e) => setUser(e.target.value)}
          aria-label="Crontab kullanıcısı"
        >
          <option value="">{info ? `${info.username} (bağlı kullanıcı)` : "Bağlı kullanıcı"}</option>
          {options.map((u) => (
            <option key={u.name} value={u.name}>
              {u.name}
            </option>
          ))}
        </Select>
        {user && (
          <span className="text-[12px] text-t3">başka kullanıcıların crontab’ı sudo ile okunur/yazılır</span>
        )}
      </div>
      <CronEditor key={user} user={user || null} />
    </>
  );
}

function CronEditor({ user }: { user: string | null }) {
  const { data, isLoading, error, refetch, isFetching } = useServerQuery(["cron", user ?? ""], (id) =>
    systemApi.cronGet(id, user),
  );
  const [draft, setDraft] = useState<string | null>(null);
  const [mode, setMode] = useState<"table" | "raw">("table");
  const [editing, setEditing] = useState<{ index: number | null } | null>(null);
  const { busy, run } = useAction();
  const invalidate = useInvalidate();
  const text = draft ?? data ?? "";
  const lines = useMemo(() => parseCron(text), [text]);
  const entries = lines
    .map((l, i) => ({ l, i }))
    .filter((x): x is { l: Entry; i: number } => x.l.kind === "entry");
  const dirty = draft != null && draft !== data;
  const invalid = validateCronText(text);

  const update = (next: CronLine[]) => setDraft(serializeCron(next));
  const saveEntry = (d: CronDraft) => {
    const idx = editing?.index;
    if (idx == null) update([...lines, { kind: "entry", ...d, enabled: true }]);
    else update(lines.map((l, i) => (i === idx && l.kind === "entry" ? { ...l, ...d } : l)));
    setEditing(null);
  };
  const toggle = (i: number, enabled: boolean) =>
    update(lines.map((l, j) => (j === i && l.kind === "entry" ? { ...l, enabled } : l)));
  const remove = async (i: number, e: Entry) => {
    if (
      await confirm({
        title: "Görev silinsin mi?",
        body: `${e.schedule} ${e.command}\nKaydetmeden önce geri alabilirsiniz.`,
        danger: true,
        confirmLabel: "Sil",
      })
    )
      update(lines.filter((_, j) => j !== i));
  };
  const save = async () => {
    if (invalid) return;
    const ok = await confirm({
      title: "Crontab kaydedilsin mi?",
      body: `${user ?? "Bağlı kullanıcı"} için crontab tamamen bu içerikle değiştirilecek.`,
      confirmLabel: "Kaydet",
    });
    if (!ok) return;
    const r = await run(
      "save",
      "Crontab kaydedilemedi",
      (id) => systemApi.cronSet(id, text, user).then(() => true),
      "Crontab kaydedildi",
    );
    if (r) {
      await invalidate("cron", user ?? "");
      setDraft(null);
    }
  };

  if (isLoading) return <LoadingRows />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const editingEntry = editing?.index != null ? lines[editing.index] : null;

  return (
    <>
      <div className="toolbar">
        <Segmented
          label="Görünüm"
          value={mode}
          onChange={setMode}
          options={[
            { id: "table", label: "Tablo" },
            { id: "raw", label: "Ham metin" },
          ]}
        />
        {mode === "table" && (
          <Button icon={<Plus />} onClick={() => setEditing({ index: null })} disabled={!!invalid}>
            Görev ekle
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {dirty && <span className="badge warn">kaydedilmemiş değişiklik</span>}
          {dirty && <Button onClick={() => setDraft(null)}>Geri al</Button>}
          <Button variant="primary" disabled={!dirty || !!invalid} loading={busy === "save"} onClick={save}>
            Kaydet
          </Button>
          <IconButton label="Yeniden oku" onClick={() => refetch()} disabled={dirty}>
            <RefreshCw className={cn(isFetching && "spin")} />
          </IconButton>
        </div>
      </div>
      {invalid && <div className="border-b border-ln px-4 py-2 text-[12px] text-err">{invalid}</div>}
      {mode === "raw" ? (
        <div className="flex min-h-0 flex-1 flex-col p-4">
          <Textarea
            className="mono min-h-0 flex-1 !resize-none text-[12px] leading-5"
            value={text}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Crontab içeriği"
            placeholder="# m h dom mon dow command"
          />
        </div>
      ) : entries.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="Zamanlanmış görev yok"
          body="Bu kullanıcının crontab’ında görev bulunmuyor."
          action={
            <Button icon={<Plus />} onClick={() => setEditing({ index: null })} disabled={!!invalid}>
              Görev ekle
            </Button>
          }
        />
      ) : (
        <TableWrap>
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-14">Etkin</th>
                <th>Zamanlama</th>
                <th>Açıklama</th>
                <th>Komut</th>
                <th className="w-20" aria-label="İşlemler" />
              </tr>
            </thead>
            <tbody>
              {entries.map(({ l, i }) => (
                <tr key={i} className={cn(!l.enabled && "text-t3")}>
                  <td>
                    <Switch
                      checked={l.enabled}
                      onCheckedChange={(v) => toggle(i, v)}
                      label={l.enabled ? "Devre dışı bırak" : "Etkinleştir"}
                    />
                  </td>
                  <td className="mono">{l.schedule}</td>
                  <td className={cn(!describeSchedule(l.schedule) && "text-t3")}>
                    {describeSchedule(l.schedule) ?? "özel"}
                  </td>
                  <td className="mono max-w-[420px] truncate" title={l.command}>
                    {l.command}
                  </td>
                  <td>
                    <span className="flex gap-1">
                      <IconButton label="Düzenle" onClick={() => setEditing({ index: i })}>
                        <Pencil />
                      </IconButton>
                      <IconButton label="Sil" onClick={() => remove(i, l)}>
                        <Trash2 />
                      </IconButton>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {editing && (
        <CronEntryDialog
          initial={
            editingEntry?.kind === "entry"
              ? { schedule: editingEntry.schedule, command: editingEntry.command }
              : null
          }
          onSave={saveEntry}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
