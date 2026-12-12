import { useState } from "react";
import { Button, Dialog, FormRow, Input } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { filesApi } from "@/services/files";
import { octal, isDirLike } from "./fileUtils";
import type { DialogProps } from "./NameDialogs";

const WHO = [
  { label: "Sahip", shift: 6 },
  { label: "Grup", shift: 3 },
  { label: "Diğer", shift: 0 },
] as const;
const BITS = [
  { label: "Okuma", bit: 4 },
  { label: "Yazma", bit: 2 },
  { label: "Çalıştırma", bit: 1 },
] as const;

function Check({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-t2">
      <input
        type="checkbox"
        className="accent-[var(--ac)]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

export function ChmodDialog({ d, serverId, actions, onClose }: DialogProps<"chmod">) {
  const [mode, setMode] = useState(d.entries[0].mode & 0o7777);
  const [text, setText] = useState(octal(d.entries[0].mode));
  const [recursive, setRecursive] = useState(false);
  const [sudo, setSudo] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasDir = d.entries.some(isDirLike);
  const validText = /^[0-7]{3,4}$/.test(text);

  const setBits = (m: number) => {
    setMode(m);
    setText(octal(m));
  };

  const submit = async () => {
    if (!validText) return;
    setBusy(true);
    const ok = await actions.attempt(
      "İzinler değiştirilemedi",
      () =>
        filesApi.chmod(
          serverId,
          d.entries.map((e) => e.path),
          text,
          recursive && hasDir,
          sudo,
        ),
      `İzinler ${text} olarak ayarlandı`,
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="İzinleri değiştir"
      description={d.entries.length === 1 ? d.entries[0].path : `${d.entries.length} öğe`}
      footer={
        <>
          <Button onClick={onClose}>İptal</Button>
          <Button variant="primary" loading={busy} disabled={!validText} onClick={submit}>
            Uygula
          </Button>
        </>
      }
    >
      <table className="tbl mb-4">
        <thead>
          <tr>
            <th />
            {BITS.map((b) => (
              <th key={b.bit}>{b.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WHO.map((w) => (
            <tr key={w.shift}>
              <td className="text-t2">{w.label}</td>
              {BITS.map((b) => {
                const mask = b.bit << w.shift;
                return (
                  <td key={b.bit}>
                    <input
                      type="checkbox"
                      className="accent-[var(--ac)]"
                      aria-label={`${w.label} ${b.label}`}
                      checked={(mode & mask) !== 0}
                      onChange={(e) => setBits(e.target.checked ? mode | mask : mode & ~mask)}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <FormRow label="Sekizlik (octal)" hint={validText ? undefined : "3–4 haneli 0-7"}>
        <Input
          className="mono"
          value={text}
          maxLength={4}
          onChange={(e) => {
            const v = e.target.value.trim();
            setText(v);
            if (/^[0-7]{3,4}$/.test(v)) setMode(parseInt(v, 8));
          }}
        />
      </FormRow>
      <div className="flex flex-col gap-2">
        {hasDir && <Check checked={recursive} onChange={setRecursive} label="Alt dizinlere de uygula (-R)" />}
        <Check checked={sudo} onChange={setSudo} label="sudo ile çalıştır" />
      </div>
    </Dialog>
  );
}

export function ChownDialog({ d, serverId, actions, onClose }: DialogProps<"chown">) {
  const { data: ids } = useServerQuery(["id-names"], filesApi.idNames, { staleTime: 300_000 });
  const first = d.entries[0];
  const [owner, setOwner] = useState(
    first.uid != null ? (ids?.users[String(first.uid)] ?? String(first.uid)) : "",
  );
  const [group, setGroup] = useState(
    first.gid != null ? (ids?.groups[String(first.gid)] ?? String(first.gid)) : "",
  );
  const [recursive, setRecursive] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasDir = d.entries.some(isDirLike);

  const submit = async () => {
    if (!owner.trim()) return;
    setBusy(true);
    const ok = await actions.attempt(
      "Sahip değiştirilemedi",
      () =>
        filesApi.chown(
          serverId,
          d.entries.map((e) => e.path),
          owner.trim(),
          group.trim() || null,
          recursive && hasDir,
        ),
      "Sahip değiştirildi",
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Sahibi değiştir"
      description={d.entries.length === 1 ? first.path : `${d.entries.length} öğe`}
      footer={
        <>
          <Button onClick={onClose}>İptal</Button>
          <Button variant="primary" loading={busy} disabled={!owner.trim()} onClick={submit}>
            Uygula
          </Button>
        </>
      }
    >
      <FormRow label="Sahip (kullanıcı)">
        <Input
          autoFocus
          className="mono"
          list="dui-users"
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
        />
      </FormRow>
      <FormRow label="Grup" hint="boş bırakılırsa değişmez">
        <Input className="mono" list="dui-groups" value={group} onChange={(e) => setGroup(e.target.value)} />
      </FormRow>
      <datalist id="dui-users">
        {ids && Object.values(ids.users).map((u) => <option key={u} value={u} />)}
      </datalist>
      <datalist id="dui-groups">
        {ids && Object.values(ids.groups).map((g) => <option key={g} value={g} />)}
      </datalist>
      {hasDir && <Check checked={recursive} onChange={setRecursive} label="Alt dizinlere de uygula (-R)" />}
    </Dialog>
  );
}
