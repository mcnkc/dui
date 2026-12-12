import { Plus, RefreshCw, Search, Trash2, UserPlus, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, EmptyState, ErrorState, IconButton, Input, LoadingRows, Switch } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { systemApi } from "@/services/system";
import type { LinuxGroup, LinuxUser } from "@/types";
import { Segmented, TableWrap, useSystemInfo } from "./shared";
import { AddToGroupDialog, CreateGroupDialog, CreateUserDialog, DeleteUserDialog } from "./UserDialogs";

const EMPTY: [LinuxUser[], LinuxGroup[]] = [[], []];

type Dlg =
  | { kind: "createUser" }
  | { kind: "createGroup" }
  | { kind: "addGroup"; user: LinuxUser }
  | { kind: "delete"; user: LinuxUser };

export function UsersTab() {
  const { data, isLoading, error, refetch, isFetching } = useServerQuery(["users"], systemApi.users, {
    staleTime: 60_000,
  });
  const { data: info } = useSystemInfo();
  const [view, setView] = useState<"users" | "groups">("users");
  const [hideSystem, setHideSystem] = useState(true);
  const [q, setQ] = useState("");
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const [users, groups] = data ?? EMPTY;
  const n = q.trim().toLowerCase();
  const userList = useMemo(
    () =>
      users.filter(
        (u) =>
          (!hideSystem || !u.system) &&
          (!n || u.name.toLowerCase().includes(n) || u.gecos.toLowerCase().includes(n)),
      ),
    [users, hideSystem, n],
  );
  const groupList = useMemo(
    () =>
      groups.filter(
        (g) =>
          (!hideSystem || g.gid >= 1000 || g.members.length > 0) && (!n || g.name.toLowerCase().includes(n)),
      ),
    [groups, hideSystem, n],
  );

  return (
    <>
      <div className="toolbar">
        <Segmented
          label="Görünüm"
          value={view}
          onChange={setView}
          options={[
            { id: "users", label: "Kullanıcılar", count: users.length },
            { id: "groups", label: "Gruplar", count: groups.length },
          ]}
        />
        <label className="flex items-center gap-2 text-[12px] text-t3">
          <Switch checked={hideSystem} onCheckedChange={setHideSystem} label="Sistem hesaplarını gizle" />
          Sistem hesaplarını gizle
        </label>
        <div className="relative ml-auto w-56">
          <Search className="pointer-events-none absolute top-2 left-2.5 text-t3" />
          <Input
            className="pl-8"
            placeholder="Ara"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Kullanıcı veya grup ara"
          />
        </div>
        <Button icon={<Plus />} onClick={() => setDlg({ kind: "createUser" })} disabled={!data}>
          Kullanıcı
        </Button>
        <Button icon={<Plus />} onClick={() => setDlg({ kind: "createGroup" })} disabled={!data}>
          Grup
        </Button>
        <IconButton label="Yenile" onClick={() => refetch()}>
          <RefreshCw className={cn(isFetching && "spin")} />
        </IconButton>
      </div>
      <TableWrap>
        {isLoading && <LoadingRows rows={8} />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data &&
          view === "users" &&
          (userList.length ? (
            <UserTable list={userList} me={info?.username} onDlg={setDlg} />
          ) : (
            <EmptyState icon={Users} title="Eşleşen kullanıcı yok" />
          ))}
        {data &&
          view === "groups" &&
          (groupList.length ? (
            <GroupTable list={groupList} />
          ) : (
            <EmptyState icon={Users} title="Eşleşen grup yok" />
          ))}
      </TableWrap>
      {dlg?.kind === "createUser" && (
        <CreateUserDialog users={users} groups={groups} onClose={() => setDlg(null)} />
      )}
      {dlg?.kind === "createGroup" && <CreateGroupDialog groups={groups} onClose={() => setDlg(null)} />}
      {dlg?.kind === "addGroup" && (
        <AddToGroupDialog user={dlg.user} groups={groups} onClose={() => setDlg(null)} />
      )}
      {dlg?.kind === "delete" && <DeleteUserDialog user={dlg.user} onClose={() => setDlg(null)} />}
    </>
  );
}

function UserTable({ list, me, onDlg }: { list: LinuxUser[]; me?: string; onDlg: (d: Dlg) => void }) {
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Kullanıcı</th>
          <th>UID</th>
          <th>Gruplar</th>
          <th>Ev dizini</th>
          <th>Kabuk</th>
          <th className="w-20" aria-label="İşlemler" />
        </tr>
      </thead>
      <tbody>
        {list.map((u) => {
          const protectedUser = u.name === "root" || u.name === me;
          return (
            <tr key={u.name}>
              <td>
                <span className="flex items-center gap-2">
                  <span className="mono text-t1">{u.name}</span>
                  {u.system && <span className="badge">sistem</span>}
                  {u.name === me && <span className="badge ac">siz</span>}
                  {u.gecos && <span className="max-w-[160px] truncate text-t3">{u.gecos.split(",")[0]}</span>}
                </span>
              </td>
              <td className="mono text-t2">{u.uid}</td>
              <td className="max-w-[260px] truncate text-t2" title={u.groups.join(", ")}>
                {u.groups.join(", ") || <span className="text-t3">—</span>}
              </td>
              <td className="mono max-w-[200px] truncate text-t3">{u.home}</td>
              <td className="mono text-t3">{u.shell}</td>
              <td>
                <span className="flex gap-1">
                  <IconButton
                    label={`${u.name} kullanıcısını gruba ekle`}
                    onClick={() => onDlg({ kind: "addGroup", user: u })}
                  >
                    <UserPlus />
                  </IconButton>
                  <IconButton
                    label={
                      protectedUser ? "root veya bağlı kullanıcı silinemez" : `${u.name} kullanıcısını sil`
                    }
                    disabled={protectedUser}
                    onClick={() => onDlg({ kind: "delete", user: u })}
                  >
                    <Trash2 />
                  </IconButton>
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function GroupTable({ list }: { list: LinuxGroup[] }) {
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Grup</th>
          <th>GID</th>
          <th>Üyeler</th>
        </tr>
      </thead>
      <tbody>
        {list.map((g) => (
          <tr key={g.name}>
            <td className="mono text-t1">{g.name}</td>
            <td className="mono text-t2">{g.gid}</td>
            <td className="max-w-[520px] truncate text-t2">
              {g.members.join(", ") || <span className="text-t3">—</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
