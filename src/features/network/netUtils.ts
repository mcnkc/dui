import type { TunnelConfig, TunnelKind } from "@/types";

export const KIND_LETTER: Record<TunnelKind, string> = { local: "L", remote: "R", dynamic: "D" };
export const KIND_LABEL: Record<TunnelKind, string> = {
  local: "Yerel (-L)",
  remote: "Uzak (-R)",
  dynamic: "Dinamik SOCKS5 (-D)",
};

export function describeTunnel(t: TunnelConfig): string {
  const bind = `${t.bindHost}:${t.bindPort}`;
  if (t.kind === "dynamic") return `SOCKS5 ${bind}`;
  const dest = `${t.destHost ?? "?"}:${t.destPort ?? "?"}`;
  return t.kind === "remote" ? `sunucu ${bind} → yerel ${dest}` : `${bind} → ${dest}`;
}

/** Whether a listening address is reachable from outside the host. */
export function addressScope(addr: string): "public" | "local" | "specific" {
  const a = addr.replace(/%.*$/, "");
  if (a === "0.0.0.0" || a === "::" || a === "*" || a === "[::]") return "public";
  if (a.startsWith("127.") || a === "::1" || a === "localhost") return "local";
  return "specific";
}

/** Strip the port from an `ss` peer like `1.2.3.4:443` or `[::1]:22`. */
export function peerHost(peer: string): string {
  const i = peer.lastIndexOf(":");
  const h = i > 0 ? peer.slice(0, i) : peer;
  return h.replace(/^\[|\]$/g, "").replace(/^::ffff:/, "");
}

export function matches(q: string, ...fields: (string | number | null | undefined)[]): boolean {
  if (!q) return true;
  const n = q.toLowerCase();
  return fields.some((f) => f != null && String(f).toLowerCase().includes(n));
}

export const validPort = (p: number) => Number.isInteger(p) && p >= 1 && p <= 65535;
