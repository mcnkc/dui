import { useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { systemApi } from "@/services/system";
import { confirm } from "@/stores/confirm";
import { useAction } from "./shared";

export const SUPPORTED_PM = ["apt", "dnf", "yum", "pacman", "zypper", "apk"];
export type PkgOp = "install" | "remove" | "upgrade" | "upgrade-all";

const OP_TEXT: Record<PkgOp, { title: string; verb: string }> = {
  install: { title: "Paket kurulsun mu?", verb: "Kur" },
  remove: { title: "Paket kaldırılsın mı?", verb: "Kaldır" },
  upgrade: { title: "Seçili paketler yükseltilsin mi?", verb: "Yükselt" },
  "upgrade-all": { title: "Tüm paketler yükseltilsin mi?", verb: "Tümünü yükselt" },
};

/** Runs a package operation after confirmation and keeps its output for display. */
export function usePackageOp(manager: string) {
  const { busy, run } = useAction();
  const [output, setOutput] = useState<{ title: string; text: string } | null>(null);
  const operate = async (op: PkgOp, packages: string[]) => {
    const t = OP_TEXT[op];
    const ok = await confirm({
      title: t.title,
      body: `${manager} ile ${op === "upgrade-all" ? "tüm sistem paketleri" : packages.join(", ")} için “${op}” çalıştırılacak. Bu işlem birkaç dakika sürebilir ve servisleri yeniden başlatabilir.`,
      danger: op === "remove" || op === "upgrade-all",
      confirmLabel: t.verb,
    });
    if (!ok) return false;
    const r = await run(
      op,
      `${t.verb} başarısız`,
      (id) => systemApi.packages(id, manager, op, packages),
      `${t.verb}: tamamlandı`,
    );
    if (r != null) setOutput({ title: `${t.verb} · çıktı`, text: r });
    return r != null;
  };
  return { busy, operate, output, closeOutput: () => setOutput(null) };
}

export function OutputDialog({
  output,
  onClose,
}: {
  output: { title: string; text: string } | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={!!output}
      onOpenChange={(o) => !o && onClose()}
      title={output?.title ?? ""}
      width={760}
      footer={<Button onClick={onClose}>Kapat</Button>}
    >
      <pre className="pre max-h-[56vh]">{output?.text.trim() || "Çıktı yok"}</pre>
    </Dialog>
  );
}
