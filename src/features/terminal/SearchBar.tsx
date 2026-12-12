import { ArrowDown, ArrowUp, CaseSensitive, Regex, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui";
import { activeSession } from "./actions";
import { useTerm } from "./termStore";
import { SEARCH_DECORATIONS } from "./theme";

/** Find-in-buffer bar for the active terminal (Ctrl+Shift+F). */
export function SearchBar() {
  const setOpen = useTerm((s) => s.setSearchOpen);
  const activePane = useTerm((s) => s.activePane);
  const [q, setQ] = useState("");
  const [caseSensitive, setCase] = useState(false);
  const [regex, setRegex] = useState(false);
  const [result, setResult] = useState<{ index: number; count: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  useEffect(() => {
    const s = activeSession();
    if (!s) return;
    const sub = s.search.onDidChangeResults((r) => setResult({ index: r.resultIndex, count: r.resultCount }));
    return () => {
      sub.dispose();
      s.search.clearDecorations();
    };
  }, [activePane]);

  const find = (dir: "next" | "prev", term = q, incremental = false) => {
    const s = activeSession();
    if (!s) return;
    if (!term) {
      s.search.clearDecorations();
      setResult(null);
      return;
    }
    const opts = { caseSensitive, regex, incremental, decorations: SEARCH_DECORATIONS };
    if (dir === "next") s.search.findNext(term, opts);
    else s.search.findPrevious(term, opts);
  };

  const close = () => {
    activeSession()?.search.clearDecorations();
    setOpen(false);
    activeSession()?.focus();
  };

  return (
    <div className="absolute right-4 top-2 z-20 flex items-center gap-1 rounded-[10px] border border-ln2 bg-s2 p-1 shadow-[0_12px_32px_rgba(0,0,0,.5)]">
      <input
        ref={input}
        className="field h-7 w-56"
        placeholder="Terminalde ara"
        aria-label="Terminalde ara"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          find("next", e.target.value, true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") find(e.shiftKey ? "prev" : "next");
          if (e.key === "Escape") close();
        }}
      />
      <span className="mono min-w-14 px-1 text-center text-[11px] text-t3">
        {q && result ? (result.count === 0 ? "sonuç yok" : `${result.index + 1}/${result.count}`) : ""}
      </span>
      <IconButton label="Büyük/küçük harf duyarlı" active={caseSensitive} onClick={() => setCase((v) => !v)}>
        <CaseSensitive />
      </IconButton>
      <IconButton label="Düzenli ifade" active={regex} onClick={() => setRegex((v) => !v)}>
        <Regex />
      </IconButton>
      <IconButton label="Önceki" onClick={() => find("prev")}>
        <ArrowUp />
      </IconButton>
      <IconButton label="Sonraki" onClick={() => find("next")}>
        <ArrowDown />
      </IconButton>
      <IconButton label="Aramayı kapat" onClick={close}>
        <X />
      </IconButton>
    </div>
  );
}
