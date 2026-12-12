import * as T from "@radix-ui/react-tabs";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface TabDef {
  id: string;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
}

export function Tabs({
  tabs,
  value,
  onValueChange,
  children,
  right,
  className,
}: {
  tabs: TabDef[];
  value: string;
  onValueChange: (v: string) => void;
  children: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <T.Root
      value={value}
      onValueChange={onValueChange}
      className={cn("flex min-h-0 flex-1 flex-col", className)}
    >
      <div className="tabs items-center">
        <T.List className="flex gap-0.5" aria-label="Sekmeler">
          {tabs.map((t) => (
            <T.Trigger key={t.id} value={t.id} className="tab">
              {t.icon}
              {t.label}
              {t.badge}
            </T.Trigger>
          ))}
        </T.List>
        {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
      </div>
      {children}
    </T.Root>
  );
}

export function TabPanel({
  value,
  children,
  className,
}: {
  value: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <T.Content value={value} className={cn("min-h-0 flex-1 overflow-auto outline-none", className)}>
      {children}
    </T.Content>
  );
}
