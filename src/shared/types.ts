/**
 * Shared types between Host (Cordis Node runtime) and Client (DSH Web GUI).
 * Keep this module pure TypeScript with zero Node.js or DOM runtime imports.
 */

export type TunnelPhase =
  | "stopped"
  | "installing"
  | "checking"
  | "starting"
  | "running"
  | "stopping"
  | "error";

export type TunnelMode = "named" | "token";

export type TunnelEngineId = "worker-ws" | "cloudflared";

export type TunnelProtocol = "http2" | "quic" | "auto";

export type BinaryStrategy = "auto" | "managed" | "system";

export type EdgeIpVersion = "auto" | "4" | "6";

export interface TunnelConfig {
  /** Connection mode: fixed-domain named tunnel (wizard/local credentials) or dashboard token. */
  tunnelMode: TunnelMode;
  /** Selected sidecar engine implementation. */
  engine: TunnelEngineId;
  /** How the cloudflared executable should be located. */
  binaryStrategy: BinaryStrategy;
  /** Automatically download the managed sidecar binary on Start when none is found locally. */
  autoInstallBinary: boolean;
  /** Optional explicit executable path (used when strategy is 'system' or overrides 'auto'). */
  customBinaryPath: string;
  /** Cloudflare Worker base URL for the zero-binary `worker-ws` engine (defaults to https://<hostname>). */
  workerUrl: string;
  /** Shared bearer secret authenticating the local `worker-ws` connector to `/_dmt/connect` (masked in GET APIs). */
  workerSecret: string;
  /** Cloudflare Dashboard remote-managed tunnel token (passed via TUNNEL_TOKEN env, never CLI args). */
  tunnelToken: string;
  /** Optional local Magpie gateway API key for end-to-end verification and cross-device endpoint copy card (masked in GET APIs). */
  magpieApiKey: string;
  /** Cloudflare Named Tunnel UUID or name (used in 'named' mode). */
  tunnelId: string;
  /** Absolute path to Cloudflare credentials JSON file (<tunnelId>.json, used in 'named' mode). */
  credentialsFile: string;
  /** Public hostname routed to this tunnel (required in 'named', optional display hint in 'token'). */
  hostname: string;
  /** Local Magpie origin URL (default: http://127.0.0.1:3425). */
  originUrl: string;
  /** Tunnel transport protocol (http2 recommended to avoid UDP/QUIC blocking). */
  protocol: TunnelProtocol;
  /** Preferred local metrics port for /ready and health probing (fallback range 20241-20260). */
  metricsPort: number;
  /** Whether to automatically start tunnel when DSH boots (default: false for safety). */
  autoStart: boolean;
  /** Dangerous override: allow starting even if origin does not enforce 401/403 on proxied requests. */
  allowInsecureOrigin: boolean;
  /** Edge IP version passed to cloudflared (--edge-ip-version). */
  edgeIpVersion: EdgeIpVersion;
  /** Whether origin HTTPS cert verification should be disabled (for local self-signed origins). */
  noTlsVerify: boolean;
  /** Timeout in ms waiting for tunnel /ready check during startup. */
  readyTimeoutMs: number;
  /** Periodic health probe interval in ms while running. */
  healthCheckIntervalMs: number;
}

export type TunnelConfigPatch = Partial<TunnelConfig> & {
  /** Explicitly clears a previously persisted tunnelToken when true. */
  clearTunnelToken?: boolean;
  /** Explicitly clears a previously persisted magpieApiKey when true. */
  clearMagpieApiKey?: boolean;
  /** Explicitly clears a previously persisted workerSecret when true. */
  clearWorkerSecret?: boolean;
};

export type PreflightCheckId =
  | "origin_alive"
  | "origin_auth_guard"
  | "origin_auth_valid"
  | "config_and_port";

export type PreflightCheckStatus = "pass" | "fail" | "warn" | "skip";

export interface PreflightCheckResult {
  id: PreflightCheckId;
  status: PreflightCheckStatus;
  message: string;
  detail?: string;
  durationMs: number;
}

export interface PreflightReport {
  ok: boolean;
  checkedAt: number;
  selectedMetricsPort?: number;
  checks: PreflightCheckResult[];
}

export type BinarySource = "builtin" | "managed" | "system" | "custom" | "missing";

export interface BinaryInfo {
  engine: TunnelEngineId;
  resolvedPath: string | null;
  source: BinarySource;
  version: string | null;
  managedPath: string;
  platformAsset: string | null;
}

export type DownloadState =
  | "idle"
  | "downloading"
  | "verifying"
  | "done"
  | "error"
  | "cancelled";

export interface DownloadProgress {
  state: DownloadState;
  bytesReceived: number;
  bytesTotal: number | null;
  percent: number | null;
  assetName?: string;
  message?: string;
  updatedAt: number;
}

export type CloudflareLoginPhase = "idle" | "authorizing" | "authorized" | "error";

export interface CloudflareAuthStatus {
  phase: CloudflareLoginPhase;
  hasOriginCert: boolean;
  certSource: "plugin" | "system" | "none";
  certPath: string | null;
  loginUrl: string | null;
  error: string | null;
  updatedAt: number;
}

export interface DomainProvisionRequest {
  hostname: string;
  tunnelName?: string;
  overwriteDns?: boolean;
}

export interface DomainProvisionResult {
  ok: boolean;
  tunnelId?: string;
  tunnelName?: string;
  hostname?: string;
  credentialsFile?: string;
  dnsMessage?: string;
  error?: string;
}

export interface CloudflareAccountSummary {
  id: string;
  name: string;
}

export interface CloudflareZoneSummary {
  id: string;
  name: string;
  status: string;
}

export interface WorkerInspectRequest {
  /** One-shot Cloudflare API Token (used in-memory only; never persisted). */
  apiToken: string;
  /** Optional explicit Account ID when the token spans multiple accounts. */
  accountId?: string;
}

export interface WorkerDomainConflict {
  hostname: string;
  zoneName: string;
  suggestedHostname: string;
  dnsManageUrl: string;
}

export interface WorkerInspectResult {
  ok: boolean;
  accounts: CloudflareAccountSummary[];
  selectedAccountId: string | null;
  workersSubdomain: string | null;
  zones: CloudflareZoneSummary[];
  /** Existing Workers Custom Domains already bound to this script (safe to reuse immediately). */
  existingWorkerDomains?: string[];
  /** Conflict-free recommended custom hostnames derived from active zones and DNS records. */
  recommendedHostnames?: string[];
  error?: string;
}

export interface WorkerDeployRequest {
  /** One-shot Cloudflare API Token (used in-memory only; never persisted). */
  apiToken: string;
  /** Optional Account ID (auto-detected when token accesses a single account). */
  accountId?: string;
  /** Cloudflare Worker script name (default: "dsh-magpie-tunnel"). */
  scriptName?: string;
  /** Optional custom Cloudflare-hosted hostname; leave blank to use free *.workers.dev. */
  hostname?: string;
  /** Generate a brand-new TUNNEL_SECRET even if one is already saved locally. */
  rotateSecret?: boolean;
}

export interface WorkerDeployStep {
  id: "auth" | "upload" | "route" | "health" | "config";
  ok: boolean;
  /** Optional refined UI status (e.g. "pending" while new domain TLS finishes propagating). */
  status?: "ok" | "pending" | "error";
  message: string;
}

export interface WorkerDeployResult {
  ok: boolean;
  accountId?: string;
  scriptName?: string;
  workerUrl?: string;
  hostname?: string;
  routeKind?: "custom-domain" | "workers-dev";
  secretRotated?: boolean;
  healthVerified?: boolean;
  /** Set when an already-running tunnel was hot-reconnected to the newly deployed Worker. */
  reconnected?: boolean;
  /** Direct Cloudflare Dashboard URL when a brand-new account must claim a workers.dev subdomain once. */
  subdomainSetupUrl?: string;
  /** Structured recovery info when Cloudflare returns HTTP 409 [100117] (existing external DNS record). */
  dnsConflict?: WorkerDomainConflict;
  steps: WorkerDeployStep[];
  error?: string;
}

export interface MagpieKeyDetectResult {
  found: boolean;
  source: string | null;
  maskedPreview: string | null;
}

export interface PublicVerifyResult {
  ok: boolean;
  checkedAt: number;
  publicUrl: string;
  unauthStatus: number | null;
  unauthBlocked: boolean;
  authStatus: number | null;
  authOk: boolean;
  modelCount: number | null;
  latencyMs: number;
  detail: string;
}

export type LogLevel = "info" | "warn" | "error" | "debug";

export type LogSource = "manager" | "engine" | "preflight" | "binary" | "wizard";

export interface LogEntry {
  id: number;
  timestamp: number;
  level: LogLevel;
  source: LogSource;
  message: string;
}

export interface TunnelSnapshot {
  phase: TunnelPhase;
  tunnelMode: TunnelMode;
  engineId: TunnelEngineId;
  pid: number | null;
  startedAt: number | null;
  uptimeMs: number;
  publicUrl: string | null;
  hasTunnelToken: boolean;
  hasWorkerSecret: boolean;
  hasMagpieApiKey: boolean;
  magpieApiKeyPreview: string | null;
  cloudflareAuth: CloudflareAuthStatus;
  originUrl: string;
  protocol: TunnelProtocol;
  metricsPort: number | null;
  lastHealthAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  preflight: PreflightReport | null;
  binaryInfo: BinaryInfo | null;
  downloadProgress: DownloadProgress;
  configComplete: boolean;
  missingFields: string[];
}

export interface StateApiResponse {
  snapshot: TunnelSnapshot;
  config: TunnelConfig;
  cookieGateEnforced: boolean;
  pluginVersion: string;
  /** Optional RAM-only cache of the latest non-secret Cloudflare account/zone inspection result. */
  lastWorkerInspect?: WorkerInspectResult | null;
}

export interface LocalImportResult {
  found: boolean;
  sourcePath: string | null;
  detected: Partial<TunnelConfig>;
  warnings: string[];
}

export interface LogsApiResponse {
  entries: LogEntry[];
  totalBuffered: number;
}

export interface ActionApiResponse {
  ok: boolean;
  error?: string;
  snapshot: TunnelSnapshot;
  config?: TunnelConfig;
  preflight?: PreflightReport;
  importResult?: LocalImportResult;
  cloudflareAuth?: CloudflareAuthStatus;
  provisionResult?: DomainProvisionResult;
  workerInspect?: WorkerInspectResult;
  workerDeploy?: WorkerDeployResult;
  magpieKeyDetect?: MagpieKeyDetectResult;
  publicVerify?: PublicVerifyResult;
  magpieApiKey?: string;
}
