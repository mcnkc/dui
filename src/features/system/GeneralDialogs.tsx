import { useMemo, useState } from "react";
import { Button, Dialog, EmptyState, ErrorState, FormRow, Input, LoadingRows } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { cn } from "@/lib/cn";
import { systemApi } from "@/services/system";
import { confirm } from "@/stores/confirm";
import { useAction, useInvalidate } from "./shared";

const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/;

export function HostnameDialog({ current, onClose }: { current: string; onClose: () => void }) {
  const [name, setName] = useState(current);
  const { busy, run } = useAction();
  const invalidate = useInvalidate();
  const valid = HOST_RE.test(name) && name !== current;
  const save = async () => {
    const ok = await confirm({
      title: "Ana makine adı değiştirilsin mi?",
      body: `“${current}” → “${name}”. hostnamectl set-hostname çalıştırılacak; bazı servisler yeni adı ancak yeniden başlatıldığında görür.`,
      confirmLabel: "Değiştir",
    });
    if (!ok) return;
    const r = await run(
      "hostname",
      "Ana makine adı değiştirilemedi",
      (id) => systemApi.setHostname(id, name).then(() => true),
      "Ana makine adı değiştirildi",
      name,
    );
    if (r) {
      invalidate("system-info");
      onClose();
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Ana makine adını düzenle"
      description="Harf, rakam ve tire; en fazla 63 karakter."
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" disabled={!valid} loading={busy === "hostname"} onClick={save}>
            Kaydet
          </Button>
        </>
      }
    >
      <FormRow label="Yeni ad" hint={name && !HOST_RE.test(name) ? "geçersiz ad" : undefined}>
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

export function TimezoneDialog({ current, onClose }: { current: string; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(current);
  const { data, isLoading, error, refetch } = useServerQuery(["timezones"], systemApi.timezones, {
    staleTime: Infinity,
  });
  const { busy, run } = useAction();
  const invalidate = useInvalidate();
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (data ?? []).filter((t) => !n || t.toLowerCase().includes(n)).slice(0, 300);
  }, [data, q]);
  const save = async () => {
    const ok = await confirm({
      title: "Saat dilimi değiştirilsin mi?",
      body: `“${current}” → “${sel}”. timedatectl set-timezone çalıştırılacak.`,
      confirmLabel: "Değiştir",
    });
    if (!ok) return;
    const r = await run(
      "tz",
      "Saat dilimi değiştirilemedi",
      (id) => systemApi.setTimezone(id, sel).then(() => true),
      "Saat dilimi değiştirildi",
      sel,
    );
    if (r) {
      invalidate("system-info");
      onClose();
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Saat dilimini düzenle"
      description={`Geçerli: ${current || "bilinmiyor"}`}
      width={480}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" disabled={!sel || sel === current} loading={busy === "tz"} onClick={save}>
            Kaydet
          </Button>
        </>
      }
    >
      <Input
        placeholder="Ara: Europe/Istanbul"
        value={q}
        autoFocus
        onChange={(e) => setQ(e.target.value)}
        aria-label="Saat dilimi ara"
      />
      <div
        className="mt-2 h-[300px] overflow-auto rounded-lg border border-ln"
        role="listbox"
        aria-label="Saat dilimleri"
      >
        {isLoading && <LoadingRows rows={6} />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && list.length === 0 && (
          <EmptyState title={data.length ? "Eşleşen saat dilimi yok" : "Saat dilimi listesi alınamadı"} />
        )}
        {list.map((t) => (
          <button
            key={t}
            role="option"
            aria-selected={sel === t}
            onClick={() => setSel(t)}
            className={cn(
              "block h-8 w-full px-3 text-left text-t2 hover:bg-s3 hover:text-t1",
              sel === t && "bg-s2 text-t1 shadow-[inset_2px_0_0_var(--ac)]",
            )}
          >
            {t}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
