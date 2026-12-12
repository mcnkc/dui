import { Download, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, EmptyState, FormRow, Input, Spinner } from "@/components/ui";
import { systemApi } from "@/services/system";
import { OutputDialog, usePackageOp } from "./packageOps";
import { useAction } from "./shared";

const PKG_RE = /^[A-Za-z0-9][A-Za-z0-9+._:@-]*$/;

export function PackageSearch({ manager }: { manager: string }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ q: string; text: string } | null>(null);
  const [names, setNames] = useState("");
  const search = useAction();
  const { busy, operate, output, closeOutput } = usePackageOp(manager);
  const pkgs = names.split(/[\s,]+/).filter(Boolean);
  const pkgValid = pkgs.length > 0 && pkgs.every((p) => PKG_RE.test(p));

  const doSearch = async () => {
    const q = query.trim();
    if (!q) return;
    const r = await search.run("search", "Arama başarısız", (id) => systemApi.searchPackages(id, manager, q));
    if (r != null) setResult({ q, text: r });
  };
  const op = async (kind: "install" | "remove") => {
    if (await operate(kind, pkgs)) setNames("");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-6">
      <div className="g2">
        <div className="card">
          <h2>Paket ara</h2>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              doSearch();
            }}
          >
            <Input
              placeholder="ör. nginx"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Paket ara"
            />
            <Button
              type="submit"
              icon={<Search />}
              loading={search.busy === "search"}
              disabled={!query.trim()}
            >
              Ara
            </Button>
          </form>
          <div className="dl">Depolarda ada göre arar; ilk sonuçlar gösterilir.</div>
        </div>
        <div className="card">
          <h2>Ada göre kur / kaldır</h2>
          <FormRow
            label="Paket adları"
            hint={names && !pkgValid ? "geçersiz paket adı" : "boşluk veya virgülle ayırın"}
            className="!mb-0"
          >
            <div className="flex gap-2">
              <Input
                className="mono"
                placeholder="htop curl"
                value={names}
                onChange={(e) => setNames(e.target.value)}
              />
              <Button
                icon={<Download />}
                disabled={!pkgValid || !!busy}
                loading={busy === "install"}
                onClick={() => op("install")}
              >
                Kur
              </Button>
              <Button
                variant="danger"
                icon={<Trash2 />}
                disabled={!pkgValid || !!busy}
                loading={busy === "remove"}
                onClick={() => op("remove")}
              >
                Kaldır
              </Button>
            </div>
          </FormRow>
          {busy && <div className="dl">Çalışıyor; bu işlem birkaç dakika sürebilir…</div>}
        </div>
      </div>
      <div className="card flex min-h-[240px] flex-col">
        <div className="ch">
          <h2>Arama sonuçları</h2>
          {result && <span>“{result.q}”</span>}
        </div>
        {search.busy === "search" ? (
          <EmptyState title="Aranıyor…" action={<Spinner />} />
        ) : result ? (
          <pre className="pre max-h-[50vh]">{result.text.trim() || "Sonuç bulunamadı"}</pre>
        ) : (
          <EmptyState
            icon={Search}
            title="Henüz arama yapılmadı"
            body={`Arama ${manager} ile sunucuda çalışır.`}
          />
        )}
      </div>
      <OutputDialog output={output} onClose={closeOutput} />
    </div>
  );
}
