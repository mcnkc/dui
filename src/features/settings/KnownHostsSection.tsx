import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { EmptyState, IconButton, LoadingRows } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { inTauri } from "@/lib/ipc";
import { serversApi } from "@/services/servers";
import { confirm } from "@/stores/confirm";
import { Section } from "./Section";

export function KnownHostsSection() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["known-hosts"],
    queryFn: serversApi.knownHosts,
    enabled: inTauri,
  });
  return (
    <Section
      title="Bilinen ana makineler"
      sub="Onayladığınız SSH ana makine anahtarları. Bir kaydı silerseniz bir sonraki bağlantıda parmak izi yeniden sorulur."
    >
      {isLoading ? (
        <LoadingRows rows={3} />
      ) : !data?.length ? (
        <EmptyState title="Kayıtlı ana makine yok" className="!min-h-[140px]" />
      ) : (
        <div className="card !p-0 overflow-hidden">
          <table className="tbl">
            <thead>
              <tr>
                <th>Ana makine</th>
                <th>Tür</th>
                <th>Parmak izi</th>
                <th>Eklenme</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.map((h) => (
                <tr key={`${h.host}:${h.port}:${h.keyType}`}>
                  <td className="mono">
                    {h.host}:{h.port}
                  </td>
                  <td className="text-t3">{h.keyType}</td>
                  <td
                    className="mono selectable max-w-[320px] truncate text-[12px] text-t2"
                    title={h.fingerprint}
                  >
                    {h.fingerprint}
                  </td>
                  <td className="text-t3">{dateTime(h.addedAt)}</td>
                  <td className="text-right">
                    <IconButton
                      label="Kaldır"
                      onClick={async () => {
                        if (
                          !(await confirm({
                            title: "Ana makine anahtarı kaldırılsın mı?",
                            body: `${h.host}:${h.port}`,
                            danger: true,
                            confirmLabel: "Kaldır",
                          }))
                        )
                          return;
                        await serversApi.removeKnownHost(h.host, h.port);
                        qc.invalidateQueries({ queryKey: ["known-hosts"] });
                      }}
                    >
                      <Trash2 />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
