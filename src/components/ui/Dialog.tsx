import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  className?: string;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width,
  className,
}: DialogProps) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="dialog-overlay" />
        <D.Content
          className={cn("dialog", className)}
          style={width ? { width: `min(${width}px, 92vw)` } : undefined}
        >
          <div className="mb-4 flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <D.Title asChild>
                <h3>{title}</h3>
              </D.Title>
              {description ? (
                <D.Description className="sub mt-1 text-[12px]">{description}</D.Description>
              ) : (
                <D.Description className="sr-only">
                  {typeof title === "string" ? title : "İletişim kutusu"}
                </D.Description>
              )}
            </div>
            <D.Close className="ib" aria-label="Kapat">
              <X />
            </D.Close>
          </div>
          {children}
          {footer && <div className="btns mt-5">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
