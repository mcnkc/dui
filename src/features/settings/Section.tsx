import type { ReactNode } from "react";

export function Section({
  title,
  sub,
  children,
  actions,
}: {
  title: string;
  sub?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="mb-8">
      <div className="mb-3 flex items-end gap-3">
        <div className="flex-1">
          <h2 className="m-0 text-[15px] font-medium">{title}</h2>
          {sub && <div className="sub text-[12px]">{sub}</div>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function SettingRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 border-b border-ln py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <div>{label}</div>
        {hint && <div className="text-[12px] text-t3">{hint}</div>}
      </div>
      <div className="flex-none">{children}</div>
    </div>
  );
}
