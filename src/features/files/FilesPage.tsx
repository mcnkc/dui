import { useCallback } from "react";
import { DragGhost } from "./PaneDragUi";
import { ConnectGate } from "@/features/servers/ConnectGate";
import { useActiveServer } from "@/hooks/useActiveServer";
import { useFiles } from "./filesStore";
import { LocalPane } from "./LocalPane";
import { RemotePane } from "./RemotePane";
import { TransferPanel } from "./TransferPanel";
import { useFileActions } from "./useFileActions";

function FileManager({ serverId }: { serverId: string }) {
  const localOpen = useFiles((s) => s.localOpen);
  const remoteCwd = useFiles((s) => s.paths[serverId]);
  const setPath = useFiles((s) => s.setPath);
  const navigate = useCallback((p: string) => setPath(serverId, p), [serverId, setPath]);
  const actions = useFileActions(serverId, remoteCwd ?? "/", navigate);
  const onUpload = useCallback((paths: string[]) => void actions.upload(paths), [actions]);
  const onDownload = useCallback(
    (paths: string[], dir: string) => void actions.downloadTo(paths, dir),
    [actions],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        {localOpen && <LocalPane onUpload={onUpload} onDownload={onDownload} />}
        {/* keyed by server so selection / sort never leak between servers */}
        <RemotePane key={serverId} serverId={serverId} />
      </div>
      <TransferPanel serverId={serverId} />
      <DragGhost />
    </div>
  );
}

export default function FilesPage() {
  const { serverId } = useActiveServer();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ConnectGate feature="Dosya yöneticisi">{serverId && <FileManager serverId={serverId} />}</ConnectGate>
    </div>
  );
}
