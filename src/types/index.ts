// Types mirroring the Rust backend DTOs (serde camelCase).

export type AuthType = "password" | "key" | "agent";
export type AiMode = "ask" | "smart" | "manual" | "auto";

export interface ServerProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  keyPath: string | null;
  groupName: string | null;
  tags: string[];
  favorite: boolean;
  environment: string | null;
  aiMode: AiMode;
  autoReconnect: boolean;
  createdAt: string;
  updatedAt: string;
  lastConnectedAt: string | null;
  hasSecret: boolean;
}

export interface ServerInput {
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  keyPath: string | null;
  groupName: string | null;
  tags: string[];
  favorite: boolean;
  environment: string | null;
  aiMode?: AiMode;
  autoReconnect?: boolean;
  /** undefined keeps the stored secret, "" clears it */
  secret?: string;
}

export type ConnState = "connecting" | "connected" | "reconnecting" | "disconnected" | "error";

export interface ConnStatus {
  serverId: string;
  state: ConnState;
  latencyMs: number | null;
  message: string | null;
}

export interface HostKeyInfo {
  host: string;
  port: number;
  keyType: string;
  fingerprint: string;
  publicKey: string;
  expected: string | null;
}

export interface KnownHost {
  host: string;
  port: number;
  keyType: string;
  fingerprint: string;
  publicKey: string;
  addedAt: string;
}

export interface ImportedHost {
  alias: string;
  host: string;
  port: number;
  user: string | null;
  identityFile: string | null;
}

export type ErrorKind =
  | "notConnected"
  | "hostKeyUnknown"
  | "hostKeyMismatch"
  | "authFailed"
  | "ssh"
  | "sftp"
  | "db"
  | "io"
  | "validation"
  | "timeout"
  | "cancelled"
  | "notFound"
  | "conflict"
  | "secret"
  | "ai"
  | "unsupported"
  | "command"
  | "internal";

export interface AppErrorPayload {
  kind: ErrorKind;
  message: string;
  data: HostKeyInfo | null;
}

export interface ActivityEntry {
  id: number;
  ts: string;
  serverId: string | null;
  category: string;
  action: string;
  detail: string | null;
  status: string;
  actor: string;
}

export interface Snippet {
  id: string;
  name: string;
  command: string;
  serverId: string | null;
  favorite: boolean;
  createdAt: string;
}

export interface ExecOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
  truncated: boolean;
  durationMs: number;
}

export type Risk = "readOnly" | "low" | "medium" | "high" | "critical" | "blocked";

export interface Assessment {
  risk: Risk;
  reasons: string[];
}

// ---------- files ----------
export type EntryKind = "file" | "dir" | "symlink" | "other";

export interface FileEntry {
  name: string;
  path: string;
  kind: EntryKind;
  size: number;
  mode: number;
  permissions: string;
  mtime: number | null;
  uid: number | null;
  gid: number | null;
  linkTarget: string | null;
  targetIsDir: boolean;
  hidden: boolean;
}

export interface FileContent {
  path: string;
  content: string;
  binary: boolean;
  size: number;
  mtime: number | null;
  sha256: string;
}

export interface WriteRequest {
  path: string;
  content: string;
  expectedSha256: string | null;
  force?: boolean;
  backup?: boolean;
  createOnly?: boolean;
}

export interface WriteResult {
  sha256: string;
  mtime: number | null;
  size: number;
  backupPath: string | null;
}

export type ArchiveFormat = "zip" | "tarGz" | "tar";

export interface IdNames {
  users: Record<string, string>;
  groups: Record<string, string>;
}

export type JobState = "queued" | "running" | "paused" | "done" | "error" | "cancelled";

export interface TransferJob {
  id: string;
  serverId: string;
  direction: "upload" | "download";
  localPath: string;
  remotePath: string;
  total: number;
  transferred: number;
  state: JobState;
  error: string | null;
  bytesPerSec: number;
  createdAt: string;
}

export interface TransferRecord {
  id: string;
  serverId: string;
  direction: string;
  localPath: string;
  remotePath: string;
  size: number;
  status: string;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

// ---------- terminal ----------
export type TermEvent =
  { type: "data"; data: string } | { type: "exit"; code: number | null; reason: string };

// ---------- pm2 ----------
export interface Pm2App {
  pmId: number;
  name: string;
  pid: number | null;
  status: string;
  cpu: number;
  memory: number;
  uptimeSince: number | null;
  restarts: number;
  unstableRestarts: number;
  execMode: string;
  instances: number | null;
  script: string | null;
  cwd: string | null;
  interpreter: string | null;
  nodeVersion: string | null;
  outLog: string | null;
  errLog: string | null;
  watch: boolean;
  version: string | null;
}

export interface Pm2Status {
  installed: boolean;
  version: string | null;
  apps: Pm2App[];
}

export interface NewPm2App {
  name: string;
  script: string;
  cwd?: string;
  args?: string;
  interpreter?: string;
  instances?: number;
  cluster: boolean;
  watch: boolean;
  maxMemory?: string;
  env: Record<string, string>;
}

// ---------- system ----------
export interface SystemInfo {
  hostname: string;
  distroId: string;
  distroLike: string;
  distroName: string;
  distroVersion: string;
  kernel: string;
  arch: string;
  uptimeSecs: number;
  cpuModel: string;
  cpuCores: number;
  memTotal: number;
  swapTotal: number;
  timezone: string;
  packageManager: string | null;
  hasSystemd: boolean;
  username: string;
  isRoot: boolean;
}

export interface DiskUsage {
  filesystem: string;
  fsType: string;
  size: number;
  used: number;
  avail: number;
  mount: string;
}

export interface Service {
  name: string;
  load: string;
  active: string;
  sub: string;
  description: string;
  enabled: string | null;
}

export interface LinuxUser {
  name: string;
  uid: number;
  gid: number;
  gecos: string;
  home: string;
  shell: string;
  system: boolean;
  groups: string[];
}

export interface LinuxGroup {
  name: string;
  gid: number;
  members: string[];
}

export interface PackageUpdate {
  name: string;
  current: string | null;
  available: string;
}

// ---------- monitoring ----------
export interface Metrics {
  ts: number;
  cpuPercent: number | null;
  cores: number;
  load: [number, number, number];
  memTotal: number;
  memUsed: number;
  memAvailable: number;
  memCached: number;
  swapTotal: number;
  swapUsed: number;
  diskTotal: number;
  diskUsed: number;
  netRxBps: number | null;
  netTxBps: number | null;
  diskReadBps: number | null;
  diskWriteBps: number | null;
  uptimeSecs: number;
  temperatureC: number | null;
}

export interface ProcessInfo {
  pid: number;
  ppid: number;
  user: string;
  cpu: number;
  mem: number;
  rss: number;
  elapsedSecs: number;
  state: string;
  command: string;
  args: string;
}

export type LogSource =
  | { kind: "journal"; unit?: string | null; priority?: number | null }
  | { kind: "auth" }
  | { kind: "syslog" }
  | { kind: "file"; path: string }
  | { kind: "pm2"; name: string };

export type StreamEvent = { type: "data"; text: string } | { type: "end"; reason: string };

// ---------- network ----------
export interface Socket {
  proto: string;
  state: string;
  local: string;
  localPort: number;
  peer: string;
  process: string | null;
  pid: number | null;
}

export interface UfwRule {
  number: number;
  to: string;
  action: string;
  from: string;
  v6: boolean;
}

export interface UfwStatus {
  installed: boolean;
  active: boolean;
  rules: UfwRule[];
  raw: string;
}

export type TunnelKind = "local" | "remote" | "dynamic";

export interface TunnelConfig {
  id: string;
  serverId: string;
  name: string;
  kind: TunnelKind;
  bindHost: string;
  bindPort: number;
  destHost: string | null;
  destPort: number | null;
  autoStart: boolean;
  createdAt: string;
}

export interface TunnelStatus {
  id: string;
  running: boolean;
  activeConnections: number;
  totalConnections: number;
  error: string | null;
}

// ---------- deployments ----------
export interface Deployment {
  id: string;
  serverId: string;
  name: string;
  repoUrl: string;
  branch: string;
  directory: string;
  installCmd: string | null;
  buildCmd: string | null;
  pm2Name: string | null;
  env: Record<string, string>;
  healthUrl: string | null;
  keepReleases: number;
  /** "inplace": legacy git checkout updated in place; "releases": releases/ + current symlink. */
  layout: DeploymentLayout;
  createdAt: string;
  updatedAt: string;
}

export type DeploymentLayout = "inplace" | "releases";

export interface DeploymentRelease {
  name: string;
  commit: string;
  createdAt: string;
  active: boolean;
}

export interface DeploymentReleases {
  active: string | null;
  /** Newest first. */
  releases: DeploymentRelease[];
}

export interface DeploymentRun {
  id: string;
  deploymentId: string;
  startedAt: string;
  finishedAt: string | null;
  status: string;
  commitHash: string | null;
  log: string;
}

export type DeployEvent =
  | { type: "started"; runId: string; deploymentId: string }
  | { type: "log"; runId: string; deploymentId: string; text: string }
  | { type: "step"; runId: string; deploymentId: string; step: string; status: string }
  | { type: "finished"; runId: string; deploymentId: string; status: string };

// ---------- AI ----------
export type StepStatus =
  "pending" | "reviewing" | "awaiting" | "running" | "done" | "error" | "denied" | "blocked";

/** Independent second-model safety review of an AI step. */
export interface StepReview {
  /** 0 = certainly harmful, 100 = clearly safe and matches the request. */
  score: number;
  verdict: "safe" | "caution" | "dangerous";
  summary: string;
  concerns: string[];
  /** The review could not run; the step was sent for approval instead. */
  failed: boolean;
}
export type Decision = "auto" | "approve" | "confirm" | "manual" | "block";

export interface StepView {
  id: string;
  tool: string;
  title: string;
  preview: string;
  risk: Risk;
  reasons: string[];
  status: StepStatus;
  decision: Decision | null;
  result: string | null;
  review?: StepReview | null;
  /** Local backup of the file this step changed (undo). */
  backup?: StepBackup | null;
}

/** Local backup of a file changed by an AI step. */
export interface StepBackup {
  id: string;
  path: string;
  /** Whether the file existed before the AI wrote it (undo deletes it otherwise). */
  existed: boolean;
  /** Undo is possible (previous state kept and not yet restored). */
  available: boolean;
  /** Why the previous content was not kept (too large, binary). */
  skippedReason: string | null;
  restoredAt: string | null;
}

export type TranscriptItem =
  | { kind: "user"; text: string; attachments?: AttachmentRef[]; approveAll?: boolean }
  | { kind: "assistant"; text: string; model?: string }
  | { kind: "plan"; title: string; steps: string[] }
  | { kind: "step"; step: StepView };

export interface Conversation {
  id: string;
  serverId: string | null;
  title: string;
  createdAt: string;
  updatedAt: string;
}

/** Where an AI attachment came from; clicking its chip goes back there. */
export type AttachmentSource =
  | { kind: "file"; serverId: string; path: string }
  | { kind: "dir"; serverId: string; path: string }
  | { kind: "page"; page: string };

/** What a message shows for an attachment (its content goes to the model separately). */
export interface AttachmentRef {
  label: string;
  source?: AttachmentSource;
}

/** Last token usage of a conversation; limit is the model's input window, when known. */
export interface AiUsage {
  promptTokens: number;
  totalTokens: number;
  limit: number | null;
}

export type AiEvent = { conversationId: string } & (
  | { type: "turnStarted" }
  | { type: "thinking" }
  | { type: "text"; text: string; model?: string }
  /** Streaming: a piece of the assistant text being generated. */
  | { type: "textDelta"; text: string }
  | { type: "plan"; title: string; steps: string[] }
  | { type: "step"; step: StepView }
  | { type: "error"; message: string }
  | { type: "usage"; usage: AiUsage }
  /** The assistant moved the user's view (never runs anything on the server). */
  | {
      type: "uiAction";
      serverId: string;
      action: "open_file" | "open_folder" | "refresh_files" | "open_page" | "type_in_terminal";
      path?: string;
      page?: string;
      command?: string;
    }
  | { type: "turnFinished"; status: "done" | "cancelled" | "error" }
);

export interface AppInfo {
  version: string;
  dataDir: string;
  platform: string;
}
