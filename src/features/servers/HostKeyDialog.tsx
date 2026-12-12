import { ShieldAlert, ShieldQuestion } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { useHostKey } from "./hostKey";

export function HostKeyDialog() {
  const { info, mismatch, close } = useHostKey();
  return (
    <Dialog
      open={!!info}
      onOpenChange={(o) => !o && close(false)}
      width={520}
      title={
        <span className="flex items-center gap-2">
          {mismatch ? <ShieldAlert className="text-err" /> : <ShieldQuestion className="text-warn" />}
          {mismatch ? "Ana makine anahtarı DEĞİŞTİ" : "Bilinmeyen ana makine"}
        </span>
      }
      footer={
        <>
          <Button onClick={() => close(false)} autoFocus>
            Bağlanma
          </Button>
          <Button variant={mismatch ? "danger" : "primary"} onClick={() => close(true)}>
            {mismatch ? "Yeni anahtara yine de güven" : "Güven ve bağlan"}
          </Button>
        </>
      }
    >
      {info && (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-t2">
            {mismatch
              ? "Bu sunucunun kimlik anahtarı daha önce kaydedilenden farklı. Sunucu yeniden kurulmadıysa bu bir ortadaki adam saldırısı olabilir. Parmak izini sunucu yöneticisiyle doğrulayın."
              : "Bu sunucuya ilk kez bağlanıyorsunuz. Parmak izini sunucudaki değerle karşılaştırın (ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub)."}
          </p>
          <div className="card !p-3">
            <div className="lb mb-1">
              {info.host}:{info.port} · {info.keyType}
            </div>
            <div className="mono selectable break-all text-[12px] text-t1">{info.fingerprint}</div>
            {info.expected && (
              <>
                <div className="lb mb-1 mt-3">Önceden güvenilen</div>
                <div className="mono selectable break-all text-[12px] text-err">{info.expected}</div>
              </>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
