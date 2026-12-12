# DUI frontend conventions

- UI language: Turkish. Visual language: the reference design (`src/styles/globals.css`). Reuse its classes:
  `card`, `card hov`, `row`, `lb`, `big`, `dl`, `ch`, `badge {ok|warn|err|ac}`, `bt` (via `Button`), `ib` (via `IconButton`),
  `tbl` (tables, sticky headers), `toolbar`, `tabs/tab` (via `Tabs`), `pre`, `cmd`, `field` (via `Input/Select/Textarea`),
  `dot {off|warn|err}`, `meter`, `progress`, `empty`, `skel`, `mono`, `title`, `sub`.
  Tailwind 4 utilities use the tokens: `bg-s0..s3`, `border-ln`, `border-ln2`, `text-t1..t3`, `text-ac`, `text-ok`, `text-warn`, `text-err`.
- Grayscale UI; accent `--ac` only for active/focus/selection/AI/charts. No gradients, no glow, no emoji.
- Icons: `lucide-react`, default 16px (CSS sets size).
- Data: TanStack Query. Server-scoped data must use `useServerQuery([...key], (serverId) => api(...))`
  (server id is part of the key → no data mixing between servers). Mutations: call service, then `qc.invalidateQueries`.
- Services in `src/services/*` (typed wrappers over Tauri commands). Types in `src/types`.
- Wrap pages that need a live connection in `<ConnectGate feature="...">`.
- Feedback: `toast.ok/err(title, body)` from `@/stores/toast`; destructive actions: `await confirm({ title, body, danger: true, typeToConfirm? })`
  from `@/stores/confirm`. Errors: `errorMessage(e)` from `@/lib/ipc`.
- States: every view needs loading (`LoadingRows`/`skel`), empty (`EmptyState`) and error (`ErrorState`) states. Never show fake data.
- Formatting helpers: `@/lib/format` (bytes, rate, percent, duration, relativeTime, dateTime, unixTime).
- Ask AI about something: `useAi.getState().setAttachment({ label, content }); useUi.getState().setAiOpen(true)`.
- Open a file in the editor: `openInEditor(serverId, path)` from `@/features/editor/editorStore` (editor feature).
- Pages are default exports in `src/features/<name>/<Name>Page.tsx`. FLUSH pages (files, terminal, editor, processes,
  network, system, deployments, monitoring) manage their own padding/scroll: root should be `flex min-h-0 flex-1 flex-col`.
- Keep components small (< ~250 lines); split into files inside the feature folder.
- Checks: `npx tsc -b --noEmit`, `npx eslint src`, `npx vitest run`.
