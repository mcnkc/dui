import { Radio, Search } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { useServerQuery } from "@/hooks/useServerQuery";
import { systemApi } from "@/services/system";
import { LINE_OPTIONS, PRIORITY_LABELS, SOURCE_LABELS, type LogForm, type SourceKind } from "./logUtils";

interface Props {
  form: LogForm;
  onChange: (patch: Partial<LogForm>) => void;
  valid: boolean;
  loading: boolean;
  live: boolean;
  onQuery: () => void;
  onToggleLive: () => void;
}

function UnitInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useServerQuery(["services"], systemApi.services, { staleTime: 60_000 });
  return (
    <>
      <Input
        className="w-[200px]"
        list="log-units"
        placeholder="nginx.service"
        aria-label="Servis adı"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id="log-units">
        {data?.map((s) => (
          <option key={s.name} value={s.name} />
        ))}
      </datalist>
    </>
  );
}

export function LogControls({ form, onChange, valid, loading, live, onQuery, onToggleLive }: Props) {
  const journal = form.kind === "journal" || form.kind === "unit";
  return (
    <form
      className="toolbar flex-wrap"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !live) onQuery();
      }}
    >
      <Select
        className="w-[200px]"
        aria-label="Kaynak"
        value={form.kind}
        onChange={(e) => onChange({ kind: e.target.value as SourceKind })}
      >
        {(Object.keys(SOURCE_LABELS) as SourceKind[]).map((k) => (
          <option key={k} value={k}>
            {SOURCE_LABELS[k]}
          </option>
        ))}
      </Select>
      {form.kind === "unit" && <UnitInput value={form.unit} onChange={(unit) => onChange({ unit })} />}
      {form.kind === "file" && (
        <Input
          className="w-[240px] font-mono"
          placeholder="/var/log/nginx/error.log"
          aria-label="Dosya yolu"
          value={form.path}
          onChange={(e) => onChange({ path: e.target.value })}
        />
      )}
      {journal && (
        <Select
          className="w-[150px]"
          aria-label="Öncelik"
          value={form.priority}
          onChange={(e) => onChange({ priority: e.target.value })}
        >
          <option value="">Tüm öncelikler</option>
          {PRIORITY_LABELS.map((l, i) => (
            <option key={i} value={String(i)}>
              {l}
            </option>
          ))}
        </Select>
      )}
      <Select
        className="w-[110px]"
        aria-label="Satır sayısı"
        value={form.lines}
        onChange={(e) => onChange({ lines: Number(e.target.value) })}
      >
        {LINE_OPTIONS.map((n) => (
          <option key={n} value={n}>
            {n} satır
          </option>
        ))}
      </Select>
      <Input
        className="w-[180px]"
        placeholder={live ? "grep (yalnız sorgu)" : "Sunucuda grep…"}
        aria-label="Sunucu tarafı grep"
        value={form.grep}
        disabled={live}
        onChange={(e) => onChange({ grep: e.target.value })}
      />
      <Button type="submit" variant="primary" icon={<Search />} loading={loading} disabled={!valid || live}>
        Sorgula
      </Button>
      <Button
        icon={<Radio className={live ? "text-ac" : undefined} />}
        disabled={!valid && !live}
        onClick={onToggleLive}
        aria-pressed={live}
      >
        {live ? "Canlı · durdur" : "Canlı"}
      </Button>
    </form>
  );
}
