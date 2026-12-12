import { Copy } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { toast } from "@/stores/toast";

export interface CommandOutput {
  title: string;
  text: string;
}

export function OutputDialog({ output, onClose }: { output: CommandOutput | null; onClose: () => void }) {
  return (
    <Dialog
      open={!!output}
      onOpenChange={(o) => !o && onClose()}
      title={output?.title ?? ""}
      width={640}
      footer={
        <>
          <Button
            icon={<Copy />}
            onClick={() =>
              output &&
              void navigator.clipboard.writeText(output.text).then(() => toast.ok("Panoya kopyalandı"))
            }
          >
            Kopyala
          </Button>
          <Button variant="primary" onClick={onClose}>
            Kapat
          </Button>
        </>
      }
    >
      <pre className="pre m-0 max-h-[50vh]">{output?.text.trim() || "(çıktı yok)"}</pre>
    </Dialog>
  );
}
