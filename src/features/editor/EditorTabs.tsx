import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { baseName } from "./language";
import { isDirty, type EditorTab } from "./editorStore";

interface Props {
  tabs: EditorTab[];
  activeId: string | null;
  activeServerId: string | null;
  serverName: (id: string) => string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
}

export function EditorTabs({ tabs, activeId, activeServerId, serverName, onSelect, onClose }: Props) {
  return (
    <div className="tabs overflow-x-auto" role="tablist" aria-label="Açık dosyalar">
      {tabs.map((t) => {
        const dirty = isDirty(t);
        const foreign = t.serverId !== activeServerId;
        return (
          <div
            key={t.id}
            role="tab"
            tabIndex={0}
            aria-selected={t.id === activeId}
            title={`${serverName(t.serverId)}:${t.path}`}
            className={cn("tab group flex-none cursor-pointer", t.id === activeId && "on")}
            onClick={() => onSelect(t.id)}
            onKeyDown={(e) => e.key === "Enter" && onSelect(t.id)}
            onAuxClick={(e) => e.button === 1 && onClose(t.id)}
          >
            <span className="mono max-w-[200px] truncate text-[12px]">{baseName(t.path)}</span>
            {foreign && <span className="badge">{serverName(t.serverId)}</span>}
            {(t.conflict || t.remoteChanged) && <span className="dot warn" aria-label="Sunucuda değişti" />}
            <span className="relative grid size-4 place-items-center">
              {dirty && (
                <span
                  className="absolute size-2 rounded-full bg-t2 group-hover:hidden"
                  aria-label="Kaydedilmemiş"
                />
              )}
              <button
                type="button"
                aria-label={`${baseName(t.path)} sekmesini kapat`}
                className={cn(
                  "grid size-4 place-items-center rounded text-t3 hover:bg-s3 hover:text-t1 [&_svg]:!size-3",
                  dirty && "hidden group-hover:grid",
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(t.id);
                }}
              >
                <X />
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
