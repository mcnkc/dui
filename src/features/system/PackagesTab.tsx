import { Package } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorState, LoadingRows } from "@/components/ui";
import { SUPPORTED_PM } from "./packageOps";
import { PackageSearch } from "./PackageSearch";
import { Segmented, useSystemInfo } from "./shared";
import { UpdatesView } from "./UpdatesView";

export function PackagesTab() {
  const { data: info, isLoading, error, refetch } = useSystemInfo();
  const [view, setView] = useState<"updates" | "search">("updates");
  if (isLoading) return <LoadingRows />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const pm = info?.packageManager;
  if (!pm || !SUPPORTED_PM.includes(pm))
    return (
      <EmptyState
        icon={Package}
        title="Paket yöneticisi desteklenmiyor"
        body={`${info?.distroName || info?.distroId || "Bu dağıtım"} için ${pm ? `“${pm}”` : "bir paket yöneticisi"} ${pm ? "henüz desteklenmiyor" : "algılanamadı"}. Desteklenenler: ${SUPPORTED_PM.join(", ")}.`}
      />
    );
  return (
    <>
      <div className="toolbar">
        <Segmented
          label="Görünüm"
          value={view}
          onChange={setView}
          options={[
            { id: "updates", label: "Güncellemeler" },
            { id: "search", label: "Ara ve kur" },
          ]}
        />
        <span className="ml-auto text-[12px] text-t3">
          paket yöneticisi <span className="mono text-t2">{pm}</span>
        </span>
      </div>
      {view === "updates" ? <UpdatesView manager={pm} /> : <PackageSearch manager={pm} />}
    </>
  );
}
