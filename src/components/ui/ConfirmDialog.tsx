import { useState } from "react";
import { useConfirm } from "@/stores/confirm";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Input } from "./Field";

export function ConfirmDialog() {
  const { open, close } = useConfirm();
  const [typed, setTyped] = useState("");
  const ok = !open?.typeToConfirm || typed.trim() === open.typeToConfirm;
  const done = (v: boolean) => {
    setTyped("");
    close(v);
  };
  return (
    <Dialog
      open={!!open}
      onOpenChange={(o) => !o && done(false)}
      title={open?.title ?? ""}
      width={440}
      footer={
        <>
          <Button onClick={() => done(false)}>Vazgeç</Button>
          <Button
            variant={open?.danger ? "danger" : "primary"}
            disabled={!ok}
            onClick={() => done(true)}
            autoFocus={!open?.typeToConfirm}
          >
            {open?.confirmLabel ?? "Onayla"}
          </Button>
        </>
      }
    >
      {open?.body && <p className="selectable m-0 whitespace-pre-wrap text-t2">{open.body}</p>}
      {open?.typeToConfirm && (
        <div className="mt-4">
          <div className="label">
            Onaylamak için <b className="mono text-t1">{open.typeToConfirm}</b> yazın
          </div>
          <Input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && ok && done(true)}
          />
        </div>
      )}
    </Dialog>
  );
}
