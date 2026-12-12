import { ArrowUpCircle, CheckCircle2, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button, EmptyState, ErrorState, Spinner } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { systemApi } from "@/services/system";
import { OutputDialog, usePackageOp } from "./packageOps";
import { TableWrap } from "./shared";

export function UpdatesView({ manager }: { manager: string }) {
  const q = useServerQuery(["updates", manager], (id) => systemApi.updates(id, manager), {
    enabled: false,
    staleTime: Infinity,
    retry: false,
  });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const { busy, operate, output, closeOutput } = usePackageOp(manager);
  const list = q.data ?? [];
  const allSel = list.length > 0 && list.every((u) => sel.has(u.name));
  const toggle = (n: string) =>
    setSel((s) => {
      const next = new Set(s);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });
  const after = async (ok: boolean) => {
    if (!ok) return;
    setSel(new Set());
    await q.refetch();
  };

  return (
    <>
      <div className="toolbar">
        <Button
          icon={<RefreshCw className={cn(q.isFetching && "spin")} />}
          onClick={() => q.refetch()}
          disabled={q.isFetching || !!busy}
        >
          Güncellemeleri denetle
        </Button>
        <Button
          icon={<ArrowUpCircle />}
          disabled={sel.size === 0 || !!busy || q.isFetching}
          loading={busy === "upgrade"}
          onClick={async () => after(await operate("upgrade", [...sel]))}
        >
          Seçilenleri yükselt{sel.size ? ` (${sel.size})` : ""}
        </Button>
        <Button
          variant="primary"
          disabled={!!busy || q.isFetching}
          loading={busy === "upgrade-all"}
          onClick={async () => after(await operate("upgrade-all", []))}
        >
          Tümünü yükselt
        </Button>
        {busy && <span className="text-[12px] text-t3">Çalışıyor; bu işlem birkaç dakika sürebilir…</span>}
      </div>
      <TableWrap>
        {q.isFetching && !q.data && (
          <EmptyState
            title="Güncellemeler denetleniyor…"
            body="Paket listeleri yenileniyor; bu işlem birkaç dakika sürebilir."
            action={<Spinner />}
          />
        )}
        {q.error && !q.isFetching && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {!q.data && !q.isFetching && !q.error && (
          <EmptyState
            icon={ArrowUpCircle}
            title="Güncellemeler henüz denetlenmedi"
            body="Denetim paket listelerini yeniler ve birkaç dakika sürebilir."
            action={<Button onClick={() => q.refetch()}>Güncellemeleri denetle</Button>}
          />
        )}
        {q.data && list.length === 0 && (
          <EmptyState icon={CheckCircle2} title="Sistem güncel" body="Yükseltilebilir paket bulunmadı." />
        )}
        {list.length > 0 && (
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-10">
                  <input
                    type="checkbox"
                    checked={allSel}
                    onChange={() => setSel(allSel ? new Set() : new Set(list.map((u) => u.name)))}
                    aria-label="Tümünü seç"
                    className="accent-[var(--ac)]"
                  />
                </th>
                <th>Paket</th>
                <th>Kurulu sürüm</th>
                <th>Yeni sürüm</th>
              </tr>
            </thead>
            <tbody>
              {list.map((u) => (
                <tr
                  key={u.name}
                  className={cn("cursor-pointer", sel.has(u.name) && "sel")}
                  onClick={() => toggle(u.name)}
                >
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={sel.has(u.name)}
                      onChange={() => toggle(u.name)}
                      aria-label={`${u.name} seç`}
                      className="accent-[var(--ac)]"
                    />
                  </td>
                  <td className="mono text-t1">{u.name}</td>
                  <td className="mono text-t3">{u.current ?? "—"}</td>
                  <td className="mono text-t2">{u.available || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </TableWrap>
      <OutputDialog output={output} onClose={closeOutput} />
    </>
  );
}
