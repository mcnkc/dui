import { ChevronRight, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { usePathHistory } from "./pathHistory";

interface Props {
  path: string;
  /** a breadcrumb was clicked (always a directory) */
  onNavigate: (path: string) => void;
  /** a typed or picked path was submitted; defaults to onNavigate */
  onSubmit?: (path: string) => void;
  /** local paths may use "\" separators */
  sep?: "/" | "\\";
  /** key for the recent-paths list; no key, no suggestions */
  historyKey?: string;
  /** shown when path is empty */
  placeholder?: string;
  /** the last segment is a file (editor): clicking it starts editing instead of navigating */
  lastIsFile?: boolean;
}

function crumbs(path: string, sep: "/" | "\\") {
  if (!path) return [];
  if (sep === "/") {
    const parts = path.split("/").filter(Boolean);
    return [
      { label: "/", path: "/" },
      ...parts.map((p, i) => ({ label: p, path: `/${parts.slice(0, i + 1).join("/")}` })),
    ];
  }
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.map((p, i) => ({ label: p, path: i === 0 ? `${p}\\` : parts.slice(0, i + 1).join("\\") }));
}

/**
 * Explorer-style path bar: breadcrumbs that navigate; a click anywhere else turns the bar into a
 * text field with the whole path selected, plus a list of recent paths.
 */
export function PathBar({
  path,
  onNavigate,
  onSubmit = onNavigate,
  sep = "/",
  historyKey,
  placeholder,
  lastIsFile,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(path);
  const [typed, setTyped] = useState(false);
  const [hi, setHi] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const history = usePathHistory((s) => (historyKey ? s.items[historyKey] : undefined));
  const push = usePathHistory((s) => s.push);

  useEffect(() => {
    if (historyKey && path) push(historyKey, path);
  }, [historyKey, path, push]);

  const suggestions = useMemo(() => {
    const all = history ?? [];
    const q = draft.trim().toLowerCase();
    // Until the user types, show the whole list, as Explorer does.
    return typed && q ? all.filter((p) => p.toLowerCase().includes(q)) : all;
  }, [history, draft, typed]);

  const start = () => {
    setDraft(path);
    setTyped(false);
    setHi(-1);
    setEditing(true);
  };

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const submit = (value: string) => {
    const p = value.trim();
    setEditing(false);
    if (p && p !== path) onSubmit(p);
  };

  if (editing) {
    return (
      <form
        className="relative min-w-0 flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          submit(hi >= 0 && suggestions[hi] ? suggestions[hi] : draft);
        }}
      >
        <div className="flex h-7 items-center rounded-lg border border-ac bg-s1">
          <input
            ref={inputRef}
            autoFocus
            className="mono h-full min-w-0 flex-1 bg-transparent px-2.5 text-[12px] text-t1 outline-none"
            aria-label="Yol"
            placeholder={placeholder}
            value={draft}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setDraft(e.target.value);
              setTyped(true);
              setHi(-1);
            }}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
              else if (e.key === "ArrowDown" && suggestions.length) {
                e.preventDefault();
                setHi((h) => (h + 1) % suggestions.length);
              } else if (e.key === "ArrowUp" && suggestions.length) {
                e.preventDefault();
                setHi((h) => (h <= 0 ? suggestions.length - 1 : h - 1));
              }
            }}
          />
          <button
            type="button"
            aria-label="Temizle"
            className="mr-1 grid size-5 place-items-center rounded text-t3 hover:bg-s3 hover:text-t1"
            // keep focus in the field
            onMouseDown={(e) => {
              e.preventDefault();
              setDraft("");
              setTyped(true);
              inputRef.current?.focus();
            }}
          >
            <X className="!size-3.5" />
          </button>
        </div>
        {suggestions.length > 0 && (
          <ul
            role="listbox"
            className="absolute inset-x-0 top-8 z-50 max-h-72 overflow-auto rounded-lg border border-ln2 bg-s2 py-1 shadow-xl"
          >
            {suggestions.map((p, i) => (
              <li
                key={p}
                role="option"
                aria-selected={i === hi}
                className={cn(
                  "mono cursor-default truncate px-3 py-1.5 text-[12px] text-t2 hover:bg-s3 hover:text-t1",
                  i === hi && "bg-s3 text-t1",
                )}
                onMouseDown={(e) => {
                  e.preventDefault();
                  submit(p);
                }}
              >
                {p}
              </li>
            ))}
          </ul>
        )}
      </form>
    );
  }

  const list = crumbs(path, sep);
  return (
    <div
      role="button"
      tabIndex={0}
      title="Yolu yazmak için tıklayın"
      className="flex h-7 min-w-0 flex-1 cursor-text items-center rounded-lg border border-ln px-1 hover:border-ln2"
      onClick={start}
      onKeyDown={(e) => (e.key === "Enter" || e.key === "F4") && start()}
    >
      {list.length === 0 && <span className="mono truncate px-1.5 text-[12px] text-t3">{placeholder}</span>}
      <nav className="flex min-w-0 items-center overflow-hidden" aria-label="Yol">
        {list.map((c, i) => {
          const isFile = lastIsFile && i === list.length - 1;
          return (
            <span key={c.path} className="flex min-w-0 items-center">
              {i > 0 && (sep === "\\" || i > 1) && <ChevronRight className="!size-3 flex-none text-t3" />}
              <button
                type="button"
                className={cn(
                  "mono truncate rounded px-1.5 py-0.5 text-[12px] hover:bg-s3",
                  isFile ? "text-t1" : "text-t2 hover:text-t1",
                )}
                onClick={(e) => {
                  if (isFile) return; // bubble up: start editing
                  e.stopPropagation();
                  onNavigate(c.path);
                }}
              >
                {c.label}
              </button>
            </span>
          );
        })}
      </nav>
    </div>
  );
}
