// Bundles Monaco locally (no CDN) so the editor works offline under the app CSP.
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import CssWorker from "monaco-editor/language/css/css.worker?worker";
import HtmlWorker from "monaco-editor/language/html/html.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import TsWorker from "monaco-editor/language/typescript/ts.worker?worker";

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === "json") return new JsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new CssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new HtmlWorker();
    if (label === "typescript" || label === "javascript") return new TsWorker();
    return new EditorWorker();
  },
};

loader.config({ monaco });

export const DUI_THEME = "dui-dark";

monaco.editor.defineTheme(DUI_THEME, {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "6b6b6b", fontStyle: "italic" },
    { token: "keyword", foreground: "8b9cf7" },
    { token: "string", foreground: "4cb782" },
    { token: "number", foreground: "e2c27a" },
  ],
  colors: {
    "editor.background": "#0a0a0a",
    "editor.foreground": "#f5f5f5",
    "editor.lineHighlightBackground": "#131313",
    "editor.lineHighlightBorder": "#131313",
    "editor.selectionBackground": "#8b9cf740",
    "editor.inactiveSelectionBackground": "#8b9cf726",
    "editorCursor.foreground": "#f5f5f5",
    "editorLineNumber.foreground": "#4a4a4a",
    "editorLineNumber.activeForeground": "#c7c7c7",
    "editorIndentGuide.background1": "#1c1c1c",
    "editorWidget.background": "#131313",
    "editorWidget.border": "#2e2e2e",
    "input.background": "#0e0e0e",
    "input.border": "#2e2e2e",
    focusBorder: "#8b9cf7",
    "scrollbarSlider.background": "#ffffff14",
    "scrollbarSlider.hoverBackground": "#ffffff29",
    "diffEditor.insertedTextBackground": "#4cb78226",
    "diffEditor.removedTextBackground": "#e5736b26",
  },
});

export const EDITOR_OPTIONS: monaco.editor.IStandaloneEditorConstructionOptions = {
  fontFamily: '"Geist Mono Variable", ui-monospace, Consolas, monospace',
  fontSize: 13,
  lineHeight: 20,
  minimap: { enabled: false },
  automaticLayout: true,
  scrollBeyondLastLine: false,
  smoothScrolling: true,
  renderLineHighlight: "all",
  padding: { top: 12 },
  tabSize: 2,
  fixedOverflowWidgets: true,
};

export { monaco };
