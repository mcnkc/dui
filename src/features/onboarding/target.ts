/** Parse an SSH target like `user@host:port`, `host`, `[::1]:2222` or `ssh user@host -p 22`. */
export interface Target {
  username: string | null;
  host: string;
  port: number | null;
}

export function parseTarget(raw: string): Target | null {
  let s = raw.trim();
  if (!s) return null;
  let port: number | null = null;
  // Accept a pasted `ssh ... -p 2222 user@host` command.
  if (/^ssh\s/i.test(s)) {
    const parts = s.split(/\s+/).slice(1);
    let dest = "";
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === "-p" && parts[i + 1]) port = Number(parts[++i]) || null;
      else if (parts[i].startsWith("-")) {
        if (/^-[ioFlJLRDbcemOQSWw]$/.test(parts[i])) i++; // option with an argument
      } else dest = parts[i];
    }
    if (!dest) return null;
    s = dest;
  }
  s = s.replace(/^ssh:\/\//i, "");
  let username: string | null = null;
  const at = s.lastIndexOf("@");
  if (at > 0) {
    username = s.slice(0, at);
    s = s.slice(at + 1);
  }
  let host = s;
  const v6 = /^\[([^\]]+)\](?::(\d+))?$/.exec(s);
  if (v6) {
    host = v6[1];
    if (v6[2]) port = Number(v6[2]);
  } else if ((s.match(/:/g) ?? []).length === 1) {
    const [h, p] = s.split(":");
    host = h;
    if (p) {
      const n = Number(p);
      if (!Number.isInteger(n)) return null;
      port = n;
    }
  }
  if (!host || /\s/.test(host)) return null;
  if (port != null && (port < 1 || port > 65535)) return null;
  return { username, host, port };
}

/** Inverse of parseTarget, for showing a saved server in the same field. */
export function formatTarget(username: string, host: string, port: number): string {
  const h = host.includes(":") ? `[${host}]` : host;
  return `${username ? `${username}@` : ""}${h}${port && port !== 22 ? `:${port}` : ""}`;
}
