import type { Deployment } from "@/types";
import type { PlanStep } from "./pipeline";

/** Transparent summary: exactly which commands run, in order. */
export function PlanCard({ d, plan }: { d: Deployment; plan: PlanStep[] }) {
  const envKeys = Object.keys(d.env);
  return (
    <div className="card">
      <div className="ch mb-3">
        <h2>Çalışacak adımlar</h2>
        <span>
          sırayla,{" "}
          {d.layout === "releases" ? `${d.directory}/releases altında yeni sürümde` : `${d.directory} içinde`}{" "}
          · giriş kabuğuyla
        </span>
      </div>
      <ol className="flex flex-col gap-3">
        {plan.map((s, i) => (
          <li key={s.label} className="flex gap-3">
            <span className="si mono text-[11px]">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="text-t1">{s.label}</span>
                {s.note && <span className="text-[12px] text-t3">{s.note}</span>}
              </div>
              <div className="cmd mt-1.5">{s.commands.map((c) => `$ ${c}`).join("\n")}</div>
            </div>
          </li>
        ))}
      </ol>
      <dl className="mt-4 grid grid-cols-[140px_1fr] gap-x-3 gap-y-1 text-[12px]">
        <dt className="text-t3">Ortam değişkenleri</dt>
        <dd className="mono truncate text-t2">{envKeys.length ? envKeys.join(", ") : "—"}</dd>
        <dt className="text-t3">PM2 uygulaması</dt>
        <dd className="mono text-t2">{d.pm2Name || "—"}</dd>
        <dt className="text-t3">Sağlık kontrolü</dt>
        <dd className="mono truncate text-t2">{d.healthUrl || "—"}</dd>
        <dt className="text-t3">Düzen</dt>
        <dd className="text-t2">
          {d.layout === "releases"
            ? "sürümler (releases/ + current)"
            : "yerinde (eski düzen, tek git kopyası)"}
        </dd>
        <dt className="text-t3">Saklanacak sürüm</dt>
        <dd className="text-t2">
          {d.layout === "releases" ? `${d.keepReleases} + etkin sürüm` : "kullanılmıyor"}
        </dd>
      </dl>
    </div>
  );
}
