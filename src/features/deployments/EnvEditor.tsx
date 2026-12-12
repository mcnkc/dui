import { Eye, EyeOff, Plus, X } from "lucide-react";
import { useState } from "react";
import { Button, IconButton, Input } from "@/components/ui";
import { cn } from "@/lib/cn";

export interface EnvRow {
  id: number;
  key: string;
  value: string;
}

export const ENV_KEY_RE = /^[A-Za-z0-9_]+$/;

let seq = 0;
export const envRow = (key = "", value = ""): EnvRow => ({ id: ++seq, key, value });

/** Key/value rows; values are masked unless revealed per row. */
export function EnvEditor({ rows, onChange }: { rows: EnvRow[]; onChange: (rows: EnvRow[]) => void }) {
  const [shown, setShown] = useState<Set<number>>(new Set());
  const set = (id: number, patch: Partial<EnvRow>) =>
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const toggle = (id: number) =>
    setShown((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const keys = rows.map((r) => r.key);
  return (
    <div className="flex flex-col gap-2">
      {rows.map((r) => {
        const dup = r.key && keys.filter((k) => k === r.key).length > 1;
        const bad = (r.key && !ENV_KEY_RE.test(r.key)) || dup;
        return (
          <div key={r.id} className="flex items-center gap-2">
            <Input
              className={cn("mono w-[38%] flex-none", bad && "!border-err")}
              placeholder="ANAHTAR"
              value={r.key}
              onChange={(e) => set(r.id, { key: e.target.value.trim() })}
              aria-label="Değişken adı"
              aria-invalid={!!bad}
            />
            <Input
              className="mono flex-1"
              type={shown.has(r.id) ? "text" : "password"}
              placeholder="değer"
              value={r.value}
              onChange={(e) => set(r.id, { value: e.target.value })}
              aria-label={`${r.key || "değişken"} değeri`}
            />
            <IconButton
              label={shown.has(r.id) ? "Değeri gizle" : "Değeri göster"}
              onClick={() => toggle(r.id)}
            >
              {shown.has(r.id) ? <EyeOff /> : <Eye />}
            </IconButton>
            <IconButton label="Satırı sil" onClick={() => onChange(rows.filter((x) => x.id !== r.id))}>
              <X />
            </IconButton>
          </div>
        );
      })}
      <div>
        <Button icon={<Plus />} onClick={() => onChange([...rows, envRow()])}>
          Değişken ekle
        </Button>
      </div>
    </div>
  );
}
