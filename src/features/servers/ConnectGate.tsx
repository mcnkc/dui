import { PlugZap, Server, WifiOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, EmptyState, Spinner } from "@/components/ui";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useServerDialog } from "./serverDialog";
import { useConnect } from "./useConnect";

/** Renders children only when the active server is connected; otherwise an honest state. */
export function ConnectGate({ children, feature }: { children: ReactNode; feature: string }) {
  const { server, status, connected, servers, isLoading } = useActiveServer();
  const connect = useConnect();
  const [busy, setBusy] = useState(false);
  const openDialog = useServerDialog((s) => s.openNew);

  if (connected) return <>{children}</>;
  if (isLoading)
    return (
      <div className="empty">
        <Spinner />
      </div>
    );
  if (!servers.length || !server)
    return (
      <EmptyState
        icon={Server}
        title="Sunucu seçilmedi"
        body={`${feature} için önce bir sunucu ekleyin veya seçin.`}
        action={
          <Button variant="primary" onClick={openDialog}>
            Sunucu ekle
          </Button>
        }
      />
    );
  const state = status?.state;
  if (state === "connecting" || state === "reconnecting")
    return (
      <EmptyState
        icon={PlugZap}
        title={state === "connecting" ? "Bağlanılıyor…" : "Yeniden bağlanılıyor…"}
        body={status?.message ?? `${server.name} sunucusuna bağlanılıyor.`}
        action={<Spinner />}
      />
    );
  return (
    <EmptyState
      icon={WifiOff}
      title={`${server.name} bağlı değil`}
      body={status?.message ?? `${feature} kullanmak için sunucuya bağlanın.`}
      action={
        <Button
          variant="primary"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            await connect(server.id);
            setBusy(false);
          }}
        >
          Bağlan
        </Button>
      }
    />
  );
}
