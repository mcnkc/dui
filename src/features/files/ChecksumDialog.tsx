import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Copy } from "lucide-react";
import { useState } from "react";
import { Button, Dialog, FormRow, IconButton, Select } from "@/components/ui";
import { errorMessage } from "@/lib/ipc";
import { filesApi } from "@/services/files";
import { localApi } from "@/services/general";
import { toast } from "@/stores/toast";
import type { DialogProps } from "./NameDialogs";

type Algo = "md5" | "sha1" | "sha256" | "sha512";

interface Compare {
  local: string;
  localHash: string;
  remoteHash: string;
}

export function ChecksumDialog({ d, serverId, onClose }: DialogProps<"checksum">) {
  const [algo, setAlgo] = useState<Algo>("sha256");
  const [hash, setHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cmp, setCmp] = useState<Compare | null>(null);
  const [cmpBusy, setCmpBusy] = useState(false);

  const compute = async () => {
    setBusy(true);
    setHash(null);
    try {
      setHash(await filesApi.checksum(serverId, d.entry.path, algo));
    } catch (e) {
      toast.err("Sağlama toplamı hesaplanamadı", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // Local checksums are SHA-256 only, so the comparison always uses SHA-256.
  const compare = async () => {
    const local = await openDialog({
      multiple: false,
      directory: false,
      title: "Karşılaştırılacak yerel dosya",
    });
    if (!local) return;
    setCmpBusy(true);
    setCmp(null);
    try {
      const [localHash, remoteHash] = await Promise.all([
        localApi.checksum(local),
        algo === "sha256" && hash
          ? Promise.resolve(hash)
          : filesApi.checksum(serverId, d.entry.path, "sha256"),
      ]);
      setCmp({ local, localHash, remoteHash });
    } catch (e) {
      toast.err("Karşılaştırılamadı", errorMessage(e));
    } finally {
      setCmpBusy(false);
    }
  };

  const match = cmp ? cmp.localHash.toLowerCase() === cmp.remoteHash.toLowerCase() : null;

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Sağlama toplamı"
      description={d.entry.path}
      width={560}
      footer={
        <>
          <Button loading={cmpBusy} onClick={compare}>
            Yerel dosyayla karşılaştır…
          </Button>
          <Button variant="primary" loading={busy} onClick={compute}>
            Hesapla
          </Button>
        </>
      }
    >
      <FormRow label="Algoritma">
        <Select
          value={algo}
          onChange={(e) => {
            setAlgo(e.target.value as Algo);
            setHash(null);
          }}
        >
          <option value="md5">MD5</option>
          <option value="sha1">SHA-1</option>
          <option value="sha256">SHA-256</option>
          <option value="sha512">SHA-512</option>
        </Select>
      </FormRow>
      {hash && (
        <div className="flex items-start gap-2">
          <div className="cmd flex-1">{hash}</div>
          <IconButton
            label="Kopyala"
            onClick={() => void navigator.clipboard.writeText(hash).then(() => toast.ok("Kopyalandı"))}
          >
            <Copy />
          </IconButton>
        </div>
      )}
      {cmp && (
        <div className="mt-4 rounded-[10px] border border-ln p-3 text-[12px]">
          <div className="mb-2 flex items-center gap-2">
            <span className={match ? "badge ok" : "badge err"}>{match ? "Eşleşiyor" : "Eşleşmiyor"}</span>
            <span className="text-t3">SHA-256</span>
          </div>
          <div className="mono truncate text-t3" title={cmp.local}>
            Yerel: {cmp.local}
          </div>
          <div className="mono break-all text-t2">{cmp.localHash}</div>
          <div className="mono mt-2 text-t3">Uzak:</div>
          <div className="mono break-all text-t2">{cmp.remoteHash}</div>
        </div>
      )}
    </Dialog>
  );
}
