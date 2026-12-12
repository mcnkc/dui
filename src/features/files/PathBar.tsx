import { ChevronRight, Pencil } from "lucide-react";
import { useState } from "react";
import { IconButton } from "@/components/ui";

interface Props {
  path: string;
  onNavigate: (path: string) => void;
  /** local paths may use "\" separators */
  sep?: "/" | "\\";
}

function crumbs(path: string, sep: "/" | "\\") {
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

/** Breadcrumb path bar; click the pencil (or empty space) to type a path. */
export function PathBar({ path, onNavigate, sep = "/" }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(path);

  const start = () => {
    setDraft(path);
    setEditing(true);
  };

  if (editing) {
    return (
      <form
        className="min-w-0 flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          const p = draft.trim();
          setEditing(false);
          if (p && p !== path) onNavigate(p);
        }}
      >
        <input
          autoFocus
          className="field mono h-7 text-[12px]"
          aria-label="Yol"
          value={draft}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        />
      </form>
    );
  }

  const list = crumbs(path, sep);
  return (
    <div
      className="flex h-7 min-w-0 flex-1 items-center rounded-lg border border-ln px-1 hover:border-ln2"
      onDoubleClick={start}
    >
      <nav className="flex min-w-0 flex-1 items-center overflow-hidden" aria-label="Yol">
        {list.map((c, i) => (
          <span key={c.path} className="flex min-w-0 items-center">
            {i > 0 && sep === "/" && i > 1 && <ChevronRight className="!size-3 flex-none text-t3" />}
            {i > 0 && sep === "\\" && <ChevronRight className="!size-3 flex-none text-t3" />}
            <button
              type="button"
              className="mono truncate rounded px-1.5 py-0.5 text-[12px] text-t2 hover:bg-s3 hover:text-t1"
              onClick={() => onNavigate(c.path)}
            >
              {c.label}
            </button>
          </span>
        ))}
      </nav>
      <IconButton label="Yolu düzenle" className="!size-6" onClick={start}>
        <Pencil className="!size-3" />
      </IconButton>
    </div>
  );
}
