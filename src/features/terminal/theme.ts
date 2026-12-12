import type { ITerminalOptions } from "@xterm/xterm";

/** Terminal look derived from the design tokens (globals.css). */
export const TERM_FONT = '"Geist Mono Variable", ui-monospace, Consolas, monospace';

export const TERM_OPTIONS: ITerminalOptions = {
  fontFamily: TERM_FONT,
  fontSize: 13,
  lineHeight: 1.25,
  cursorBlink: true,
  scrollback: 10_000,
  allowProposedApi: true,
  macOptionIsMeta: true,
  rightClickSelectsWord: false,
  theme: {
    background: "#0a0a0a",
    foreground: "#f5f5f5",
    cursor: "#f5f5f5",
    cursorAccent: "#0a0a0a",
    selectionBackground: "rgba(139,156,247,.3)",
    black: "#1c1c1c",
    red: "#e5736b",
    green: "#4cb782",
    yellow: "#e2c27a",
    blue: "#8b9cf7",
    magenta: "#c49bd6",
    cyan: "#7fc1c4",
    white: "#c7c7c7",
    brightBlack: "#5f5f5f",
    brightRed: "#ef9690",
    brightGreen: "#72cd9f",
    brightYellow: "#ecd5a0",
    brightBlue: "#abb7fa",
    brightMagenta: "#d7b8e4",
    brightCyan: "#a2d4d6",
    brightWhite: "#f5f5f5",
  },
};

export const SEARCH_DECORATIONS = {
  matchBackground: "#2a2f4a",
  matchOverviewRuler: "#8b9cf7",
  activeMatchBackground: "#8b9cf7",
  activeMatchColorOverviewRuler: "#f5f5f5",
};

/** Resolves once the terminal font is available so xterm measures cells correctly. */
export const fontReady: Promise<void> =
  typeof document !== "undefined" && "fonts" in document
    ? document.fonts
        .load(`13px ${TERM_FONT}`)
        .then(() => undefined)
        .catch(() => undefined)
    : Promise.resolve();
