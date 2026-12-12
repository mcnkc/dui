import { useMemo, useState } from "react";
import { Button, Dialog, FormRow, Input, Select, Switch } from "@/components/ui";
import { cn } from "@/lib/cn";
import { systemApi } from "@/services/system";
import { confirm } from "@/stores/confirm";
import type { LinuxGroup, LinuxUser } from "@/types";
import { useAction, useInvalidate } from "./shared";

const NAME_RE = /^[a-z_][a-z0-9_-]{0,31}$/;
const COMMON_SHELLS = ["/bin/bash", "/bin/sh", "/bin/zsh", "/usr/sbin/nologin"];

function useDone(onClose: () => void) {
  const invalidate = useInvalidate();
  return () => {
    invalidate("users");
    onClose();
  };
}

export function CreateUserDialog({
  users,
  groups,
  onClose,
}: {
  users: LinuxUser[];
  groups: LinuxGroup[];
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [shell, setShell] = useState("/bin/bash");
  const [home, setHome] = useState(true);
  const [sel, setSel] = useState<string[]>([]);
  const [gq, setGq] = useState("");
  const { busy, run } = useAction();
  const done = useDone(onClose);
  const shells = useMemo(
    () =>
      [...new Set([...COMMON_SHELLS, ...users.map((u) => u.shell).filter((s) => s.startsWith("/"))])].sort(),
    [users],
  );
  const groupOpts = groups.filter((g) => !gq || g.name.includes(gq.toLowerCase()));
  const taken = users.some((u) => u.name === name);
  const valid = NAME_RE.test(name) && !taken;
  const toggle = (g: string) => setSel((s) => (s.includes(g) ? s.filter((x) => x !== g) : [...s, g]));
  const save = async () => {
    const r = await run(
      "create",
      "Kullanıcı oluşturulamadı",
      (id) => systemApi.createUser(id, name, shell || null, home, sel).then(() => true),
      "Kullanıcı oluşturuldu",
      name,
    );
    if (r) done();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Yeni kullanıcı"
      description="useradd ile oluşturulur. Parola belirlemek için terminalde passwd kullanın."
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" disabled={!valid} loading={busy === "create"} onClick={save}>
            Oluştur
          </Button>
        </>
      }
    >
      <FormRow
        label="Kullanıcı adı"
        hint={
          taken ? "bu ad kullanılıyor" : name && !NAME_RE.test(name) ? "küçük harf, rakam, _ ve -" : undefined
        }
      >
        <Input className="mono" value={name} autoFocus onChange={(e) => setName(e.target.value.trim())} />
      </FormRow>
      <FormRow label="Kabuk">
        <Select value={shell} onChange={(e) => setShell(e.target.value)}>
          {shells.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
      </FormRow>
      <label className="mb-3 flex items-center gap-2 text-[12px] text-t2">
        <Switch checked={home} onCheckedChange={setHome} label="Ev dizini oluştur" />
        Ev dizini oluştur (/home/{name || "…"})
      </label>
      <FormRow label="Ek gruplar" hint={sel.length ? sel.join(", ") : "seçilmedi"}>
        <Input
          placeholder="Grup ara"
          value={gq}
          onChange={(e) => setGq(e.target.value)}
          aria-label="Grup ara"
        />
        <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-auto">
          {groupOpts.map((g) => (
            <button
              key={g.name}
              type="button"
              aria-pressed={sel.includes(g.name)}
              onClick={() => toggle(g.name)}
              className={cn("badge cursor-pointer hover:border-ln2", sel.includes(g.name) && "ac border-ac")}
            >
              {g.name}
            </button>
          ))}
        </div>
      </FormRow>
    </Dialog>
  );
}

export function CreateGroupDialog({ groups, onClose }: { groups: LinuxGroup[]; onClose: () => void }) {
  const [name, setName] = useState("");
  const { busy, run } = useAction();
  const done = useDone(onClose);
  const taken = groups.some((g) => g.name === name);
  const valid = NAME_RE.test(name) && !taken;
  const save = async () => {
    const r = await run(
      "group",
      "Grup oluşturulamadı",
      (id) => systemApi.createGroup(id, name).then(() => true),
      "Grup oluşturuldu",
      name,
    );
    if (r) done();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Yeni grup"
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" disabled={!valid} loading={busy === "group"} onClick={save}>
            Oluştur
          </Button>
        </>
      }
    >
      <FormRow label="Grup adı" hint={taken ? "bu ad kullanılıyor" : undefined}>
        <Input
          className="mono"
          value={name}
          autoFocus
          onChange={(e) => setName(e.target.value.trim())}
          onKeyDown={(e) => e.key === "Enter" && valid && save()}
        />
      </FormRow>
    </Dialog>
  );
}

export function AddToGroupDialog({
  user,
  groups,
  onClose,
}: {
  user: LinuxUser;
  groups: LinuxGroup[];
  onClose: () => void;
}) {
  const available = groups.filter((g) => !user.groups.includes(g.name));
  const [group, setGroup] = useState(available[0]?.name ?? "");
  const { busy, run } = useAction();
  const done = useDone(onClose);
  const save = async () => {
    const r = await run(
      "add",
      "Gruba eklenemedi",
      (id) => systemApi.addToGroup(id, user.name, group).then(() => true),
      "Gruba eklendi",
      `${user.name} → ${group}`,
    );
    if (r) done();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${user.name} kullanıcısını gruba ekle`}
      description="usermod -aG ile eklenir; etkin oturumlar yeniden giriş yapana kadar değişikliği görmez."
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" disabled={!group} loading={busy === "add"} onClick={save}>
            Ekle
          </Button>
        </>
      }
    >
      <FormRow label="Grup">
        <Select value={group} onChange={(e) => setGroup(e.target.value)}>
          {available.map((g) => (
            <option key={g.name} value={g.name}>
              {g.name}
            </option>
          ))}
        </Select>
      </FormRow>
    </Dialog>
  );
}

export function DeleteUserDialog({ user, onClose }: { user: LinuxUser; onClose: () => void }) {
  const [removeHome, setRemoveHome] = useState(false);
  const { busy, run } = useAction();
  const done = useDone(onClose);
  const del = async () => {
    const ok = await confirm({
      title: `${user.name} silinsin mi?`,
      body: removeHome
        ? `Kullanıcı ve ev dizini (${user.home}) kalıcı olarak silinecek.`
        : "Kullanıcı silinecek; ev dizini yerinde kalacak.",
      danger: true,
      confirmLabel: "Sil",
      typeToConfirm: user.name,
    });
    if (!ok) return;
    const r = await run(
      "del",
      "Kullanıcı silinemedi",
      (id) => systemApi.deleteUser(id, user.name, removeHome).then(() => true),
      "Kullanıcı silindi",
      user.name,
    );
    if (r) done();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${user.name} kullanıcısını sil`}
      description={`UID ${user.uid} · ${user.home}`}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="danger" loading={busy === "del"} onClick={del}>
            Sil…
          </Button>
        </>
      }
    >
      <label className="flex items-center gap-2 text-[12px] text-t2">
        <Switch checked={removeHome} onCheckedChange={setRemoveHome} label="Ev dizinini de sil" />
        Ev dizinini ve posta kutusunu da sil (userdel -r)
      </label>
    </Dialog>
  );
}
