import { ArrowDown } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { lineLevel } from "./logUtils";

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlight(line: string, re: RegExp | null): ReactNode {
  if (!re) return line || " ";
  const parts = line.split(re);
  return parts.map((p, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="rounded-[3px] bg-ac/25 px-px text-t1">
        {p}
      </mark>
    ) : (
      p
    ),
  );
}

/** Log lines with keyword coloring, filter highlighting and auto-follow that pauses on scroll-up. */
export function LogViewer({ lines, filter, live }: { lines: string[]; filter: string; live: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const re = filter ? new RegExp(`(${escapeRe(filter)})`, "gi") : null;

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && follow) el.scrollTop = el.scrollHeight;
  }, [lines, follow]);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    if (atBottom !== follow) setFollow(atBottom);
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={ref}
        onScroll={onScroll}
        className="selectable absolute inset-0 overflow-auto bg-bg px-4 py-3 font-mono text-[12px] leading-[18px] text-t2"
        role="log"
        aria-live={live ? "polite" : "off"}
      >
        {lines.map((l, i) => {
          const lvl = lineLevel(l);
          return (
            <div
              key={i}
              className={cn(
                "whitespace-pre-wrap break-words",
                lvl === "err" && "text-err",
                lvl === "warn" && "text-warn",
              )}
            >
              {highlight(l, re)}
            </div>
          );
        })}
      </div>
      {!follow && lines.length > 0 && (
        <Button className="absolute right-4 bottom-4" icon={<ArrowDown />} onClick={() => setFollow(true)}>
          {live ? "Takip duraklatıldı · en alta git" : "En alta git"}
        </Button>
      )}
    </div>
  );
}
