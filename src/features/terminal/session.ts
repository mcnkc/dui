import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Terminal } from "@xterm/xterm";
import { errorMessage } from "@/lib/ipc";
import { terminalApi } from "@/services/terminal";
import type { TermEvent } from "@/types";
import { useTermHistory } from "./historyStore";
import { useTerm } from "./termStore";
import { fontReady, TERM_OPTIONS } from "./theme";
import { decodeBase64 } from "./util";

const DIM = "\x1b[2m";
const RED = "\x1b[31m";
const RESET = "\x1b[0m";
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

/**
 * One xterm instance bound to one backend PTY session. Lives outside React so sessions survive
 * re-renders and page navigation; the pane component only lends it a host element.
 */
export class PaneSession {
  readonly term: Terminal;
  readonly fit = new FitAddon();
  readonly search = new SearchAddon({ highlightLimit: 2000 });
  private sessionId: string | null = null;
  private status: "idle" | "opening" | "open" | "closed" = "idle";
  private opened = false;
  private disposed = false;
  private outBuf = "";
  private writing = false;
  private line = "";
  private resizeTimer: ReturnType<typeof setTimeout> | undefined;
  /** set by the page: Ctrl+Shift+F handler */
  onSearchKey: (() => void) | null = null;

  constructor(
    readonly key: string,
    readonly serverId: string,
  ) {
    this.term = new Terminal(TERM_OPTIONS);
    this.term.loadAddon(this.fit);
    this.term.loadAddon(this.search);
    this.term.onData((d) => this.onInput(d));
    this.term.onResize(({ cols, rows }) => this.queueResize(cols, rows));
    this.term.attachCustomKeyEventHandler((e) => this.onKey(e));
  }

  /** Attach to a host element (first call opens xterm and the backend session). */
  async mount(host: HTMLElement) {
    if (this.opened) {
      if (this.term.element && this.term.element.parentElement !== host) host.appendChild(this.term.element);
      this.refit();
      return;
    }
    this.opened = true;
    await fontReady;
    if (this.disposed) return;
    this.term.open(host);
    host.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      void this.pasteClipboard();
    });
    this.refit();
    void this.connect();
  }

  refit() {
    const el = this.term.element?.parentElement;
    if (!el || el.clientWidth === 0 || el.clientHeight === 0) return;
    try {
      this.fit.fit();
    } catch {
      /* not measurable yet */
    }
  }

  focus() {
    this.term.focus();
  }

  async connect() {
    if (this.disposed || this.status === "opening" || this.status === "open") return;
    this.setStatus("opening");
    try {
      const id = await terminalApi.open(this.serverId, this.term.cols, this.term.rows, (e) =>
        this.onEvent(e),
      );
      if (this.disposed) {
        void terminalApi.close(id);
        return;
      }
      if (this.current() !== "opening") return; // exited before open resolved
      this.sessionId = id;
      this.setStatus("open");
      void this.flush();
    } catch (e) {
      this.setStatus("closed");
      this.term.write(
        `\r\n${RED}Oturum açılamadı: ${errorMessage(e)}${RESET}\r\n${DIM}Enter ile yeniden dene${RESET}\r\n`,
      );
    }
  }

  private onEvent(e: TermEvent) {
    if (this.disposed) return;
    if (e.type === "data") {
      this.term.write(decodeBase64(e.data));
      return;
    }
    this.sessionId = null;
    this.outBuf = "";
    this.setStatus("closed");
    this.term.write(`\r\n${DIM}[oturum kapandı: ${e.reason}] — Enter ile yeniden bağlan${RESET}\r\n`);
  }

  private onInput(d: string) {
    if (this.status === "closed") {
      if (d === "\r") void this.connect();
      return;
    }
    this.trackLine(d);
    this.outBuf += d;
    void this.flush();
  }

  /** Type text into the shell without pressing Enter. */
  insert(text: string) {
    if (this.status === "closed") return;
    this.onInput(text);
  }

  run(text: string) {
    if (this.status === "closed") return;
    this.onInput(text.replace(/[\r\n]+$/, "") + "\r");
  }

  private async flush() {
    if (this.writing) return;
    this.writing = true;
    while (this.outBuf && this.sessionId) {
      const chunk = this.outBuf;
      this.outBuf = "";
      try {
        await terminalApi.write(this.sessionId, chunk);
      } catch {
        break;
      }
    }
    this.writing = false;
  }

  /** Best-effort reconstruction of submitted command lines for the history panel. */
  private trackLine(d: string) {
    const text = d.split(PASTE_START).join("").split(PASTE_END).join("");
    if (text.startsWith("\x1b")) return; // arrows, function keys
    for (const ch of text) {
      if (ch === "\r" || ch === "\n") {
        const l = this.line.trim();
        if (l) useTermHistory.getState().add(this.serverId, l);
        this.line = "";
      } else if (ch === "\x7f" || ch === "\b") this.line = this.line.slice(0, -1);
      else if (ch === "\x03" || ch === "\x15" || ch === "\x04") this.line = "";
      else if (ch >= " ") this.line += ch;
    }
  }

  private queueResize(cols: number, rows: number) {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      if (this.sessionId) void terminalApi.resize(this.sessionId, cols, rows).catch(() => undefined);
    }, 120);
  }

  private onKey(e: KeyboardEvent): boolean {
    if (e.type !== "keydown" || !e.ctrlKey || !e.shiftKey) return true;
    const k = e.key.toLowerCase();
    if (k === "c") {
      const sel = this.term.getSelection();
      if (sel) void navigator.clipboard.writeText(sel);
    } else if (k === "v") void this.pasteClipboard();
    else if (k === "f") this.onSearchKey?.();
    else return true;
    e.preventDefault();
    return false;
  }

  async pasteClipboard() {
    try {
      const t = await navigator.clipboard.readText();
      if (t) this.term.paste(t);
    } catch {
      /* clipboard denied */
    }
  }

  /** Plain text of the whole buffer (scrollback included). */
  bufferText(lastLines?: number): string {
    const buf = this.term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buf.length; i++) lines.push(buf.getLine(i)?.translateToString(true) ?? "");
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return (lastLines ? lines.slice(-lastLines) : lines).join("\n");
  }

  private current() {
    return this.status;
  }

  private setStatus(s: "idle" | "opening" | "open" | "closed") {
    this.status = s;
    useTerm.getState().setStatus(this.key, s);
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.resizeTimer);
    if (this.sessionId) void terminalApi.close(this.sessionId).catch(() => undefined);
    this.sessionId = null;
    this.term.dispose();
  }
}

const registry = new Map<string, PaneSession>();

export const sessions = {
  get: (key: string | null | undefined) => (key ? registry.get(key) : undefined),
  create(serverId: string): PaneSession {
    const s = new PaneSession(crypto.randomUUID(), serverId);
    registry.set(s.key, s);
    useTerm.getState().setStatus(s.key, "idle");
    return s;
  },
  dispose(key: string) {
    registry.get(key)?.dispose();
    registry.delete(key);
  },
};
