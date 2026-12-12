import { Code2, FolderOpen, Search, X } from "lucide-react";
import { useState } from "react";
import { Button, IconButton, Select, Spinner } from "@/components/ui";
import { openInEditor } from "@/features/editor/editorStore";
import { errorMessage } from "@/lib/ipc";
import { filesApi } from "@/services/files";
import { useFiles } from "./filesStore";
import { parentRemote } from "./fileUtils";

interface Props {
  serverId: string;
  cwd: string;
  onReveal: (dir: string) => void;
}

/** Name / content search under the current directory (max 500 results, backend-capped). */
export function SearchPanel({ serverId, cwd, onReveal }: Props) {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"name" | "content">("name");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [root, setRoot] = useState(cwd);

  const run = async () => {
    const pattern = q.trim();
    if (!pattern) return;
    setBusy(true);
    setError(null);
    setRoot(cwd);
    try {
      setResults(await filesApi.search(serverId, cwd, pattern, mode === "content"));
    } catch (e) {
      setError(errorMessage(e));
      setResults(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex max-h-[45%] flex-none flex-col border-b border-ln">
      <form
        className="flex items-center gap-2 px-4 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <Search className="text-t3" />
        <input
          autoFocus
          className="field h-7 flex-1 text-[12px]"
          placeholder={mode === "name" ? "Dosya adı ara…" : "Dosya içeriğinde ara…"}
          aria-label="Arama"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select
          className="!h-7 !w-36 text-[12px]"
          value={mode}
          onChange={(e) => setMode(e.target.value as "name" | "content")}
          aria-label="Arama türü"
        >
          <option value="name">Ada göre</option>
          <option value="content">İçeriğe göre</option>
        </Select>
        <Button type="submit" variant="primary" loading={busy} disabled={!q.trim()}>
          Ara
        </Button>
        <IconButton label="Aramayı kapat" onClick={() => useFiles.getState().setSearchOpen(false)}>
          <X />
        </IconButton>
      </form>
      <div className="min-h-0 overflow-auto px-4 pb-2">
        {busy && (
          <div className="flex items-center gap-2 py-2 text-[12px] text-t3">
            <Spinner /> {root} altında aranıyor…
          </div>
        )}
        {error && <div className="py-2 text-[12px] text-err">{error}</div>}
        {!busy && results?.length === 0 && <div className="py-2 text-[12px] text-t3">Sonuç bulunamadı.</div>}
        {!busy && results && results.length > 0 && (
          <div className="py-1 text-[12px] text-t3">
            {results.length >= 500 ? "İlk 500 sonuç" : `${results.length} sonuç`}
          </div>
        )}
        {!busy &&
          results?.map((p) => (
            <div key={p} className="row group h-8">
              <span className="mono min-w-0 flex-1 truncate text-[12px]" title={p}>
                {p.startsWith(`${root}/`) ? p.slice(root.length + 1) : p}
              </span>
              <IconButton
                label="Konuma git"
                className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                onClick={() => onReveal(parentRemote(p))}
              >
                <FolderOpen />
              </IconButton>
              <IconButton
                label="Editörde aç"
                className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                onClick={() => void openInEditor(serverId, p)}
              >
                <Code2 />
              </IconButton>
            </div>
          ))}
      </div>
    </div>
  );
}
