import type { AiUsage } from "@/types";

const fmt = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)} M` : n >= 1000 ? `${(n / 1000).toFixed(1)} B` : String(n);

/**
 * How full the model's context window is for this chat (tokens of the last request vs the
 * model's input limit). Gemini does not report remaining quota, so this is context only.
 */
export function UsageRing({ usage }: { usage: AiUsage | null }) {
  const r = 6;
  const c = 2 * Math.PI * r;
  const frac = usage?.limit ? Math.min(1, usage.promptTokens / usage.limit) : 0;
  const color = frac > 0.85 ? "var(--err)" : frac > 0.6 ? "var(--warn)" : "var(--ac)";
  const title = usage
    ? `Bağlam: ${fmt(usage.promptTokens)}${usage.limit ? ` / ${fmt(usage.limit)}` : ""} token` +
      (usage.limit ? ` (%${(frac * 100).toFixed(frac < 0.01 ? 1 : 0)})` : "") +
      "\nSohbet uzadıkça her istek tüm geçmişi gönderir. Yeni sohbet bağlamı sıfırlar." +
      "\nGemini kalan kota bilgisini vermez; sınır aşılırsa hata olarak görünür."
    : "Bağlam kullanımı ilk yanıttan sonra görünür";
  return (
    <span className="flex items-center gap-1 tabular-nums" title={title} aria-label={title}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
        <circle cx="8" cy="8" r={r} fill="none" stroke="var(--ln2)" strokeWidth="2" />
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={`${Math.max(frac * c, usage ? 0.6 : 0)} ${c}`}
          transform="rotate(-90 8 8)"
        />
      </svg>
      {usage?.limit ? `%${Math.round(frac * 100)}` : usage ? fmt(usage.promptTokens) : null}
    </span>
  );
}
