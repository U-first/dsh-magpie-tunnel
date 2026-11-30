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

export type TunnelMode = "quick" | "token" | "named";

export type TunnelEngineId = "cloudflared" | "libcfd";

export type TunnelProtocol = "http2" | "quic" | "auto";

export type BinaryStrategy = "auto" | "managed" | "system";

export type EdgeIpVersion = "auto" | "4" | "6";

export interface TunnelConfig {
  /** Connection mode: zero-config quick tunnel, dashboard token, or local named credentials. */
  tunnelMode: TunnelMode;
  /** Selected sidecar engine implementation. */
  engine: TunnelEngineId;
  /** How the cloudflared executable should be located. */
  binaryStrategy: BinaryStrategy;
  /** Automatically download the managed sidecar binary on Start when none is found locally. */
  autoInstallBinary: boolean;
  /** Optional explicit executable path (used when strategy is 'system' or overrides 'auto'). */
  customBinaryPath: string;
  /** Optional path to Phase 3 libcfd sidecar executable. */
  libcfdBinaryPath: string;
  /** Optional GitHub Releases API URL for managed Phase 3 libcfd sidecar downloads. */
  libcfdReleaseUrl: string;
  /** Cloudflare Dashboard remote-managed tunnel token (passed via TUNNEL_TOKEN env, never CLI args). */
  tunnelToken: string;
  /** Optional local Magpie gateway API key for end-to-end verification and mobile copy card (masked in GET APIs). */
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

export type BinarySource = "managed" | "system" | "custom" | "missing";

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
  ephemeralPublicUrl: string | null;
  hasTunnelToken: boolean;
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
  magpieKeyDetect?: MagpieKeyDetectResult;
  publicVerify?: PublicVerifyResult;
  magpieApiKey?: string;
}
