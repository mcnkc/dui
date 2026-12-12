import * as M from "@radix-ui/react-dropdown-menu";
import * as C from "@radix-ui/react-context-menu";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface MenuEntry {
  label: string;
  icon?: ReactNode;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  hint?: string;
}

function Items({
  items,
  Item,
  Separator,
}: {
  items: MenuEntry[];
  Item: typeof M.Item | typeof C.Item;
  Separator: typeof M.Separator | typeof C.Separator;
}) {
  return (
    <>
      {items.map((it, i) =>
        it.separator ? (
          <Separator key={`s${i}`} className="menu-sep" />
        ) : (
          <Item
            key={it.label}
            className={cn("menu-item", it.danger && "d")}
            disabled={it.disabled}
            onSelect={() => it.onSelect?.()}
          >
            {it.icon}
            <span className="flex-1">{it.label}</span>
            {it.hint && <span className="text-[11px] text-t3">{it.hint}</span>}
          </Item>
        ),
      )}
    </>
  );
}

export function DropdownMenu({
  trigger,
  items,
  align = "end",
}: {
  trigger: ReactNode;
  items: MenuEntry[];
  align?: "start" | "end";
}) {
  return (
    <M.Root modal={false}>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content className="menu" align={align} sideOffset={4}>
          <Items items={items} Item={M.Item} Separator={M.Separator} />
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

export function ContextMenu({ children, items }: { children: ReactNode; items: MenuEntry[] }) {
  return (
    <C.Root modal={false}>
      <C.Trigger asChild>{children}</C.Trigger>
      <C.Portal>
        <C.Content className="menu">
          <Items items={items} Item={C.Item} Separator={C.Separator} />
        </C.Content>
      </C.Portal>
    </C.Root>
  );
}
