import { ChecksumDialog } from "./ChecksumDialog";
import { useFiles } from "./filesStore";
import { CompressDialog, MoveCopyDialog, NameDialog } from "./NameDialogs";
import { ChmodDialog, ChownDialog } from "./PermDialogs";
import type { FileActions } from "./useFileActions";

/** Renders whichever file dialog is open in the files store. */
export function FileDialogs({
  serverId,
  cwd,
  actions,
}: {
  serverId: string;
  cwd: string;
  actions: FileActions;
}) {
  const d = useFiles((s) => s.dialog);
  const close = () => useFiles.getState().openDialog(null);
  if (!d) return null;
  const common = { serverId, cwd, actions, onClose: close };
  switch (d.kind) {
    case "name":
      return <NameDialog d={d} {...common} />;
    case "moveCopy":
      return <MoveCopyDialog d={d} {...common} />;
    case "compress":
      return <CompressDialog d={d} {...common} />;
    case "chmod":
      return <ChmodDialog d={d} {...common} />;
    case "chown":
      return <ChownDialog d={d} {...common} />;
    case "checksum":
      return <ChecksumDialog d={d} {...common} />;
  }
}
