/**
 * Shared types between Host (Cordis Node runtime) and Client (DSH Web GUI).
 * Keep this module pure TypeScript with zero Node.js or DOM runtime imports.
 */

export type TunnelPhase =
  | "stopped"
  | "checking"
  | "starting"
  | "running"
  | "stopping"
  | "error";

export type TunnelEngineId = "cloudflared" | "libcfd";

export type TunnelProtocol = "http2" | "quic" | "auto";

export type BinaryStrategy = "auto" | "managed" | "system";

export type EdgeIpVersion = "auto" | "4" | "6";

export interface TunnelConfig {
  /** Selected sidecar engine implementation. */
  engine: TunnelEngineId;
  /** How the cloudflared executable should be located. */
  binaryStrategy: BinaryStrategy;
  /** Optional explicit executable path (used when strategy is 'system' or overrides 'auto'). */
  customBinaryPath: string;
  /** Optional path to Phase 3 libcfd sidecar executable. */
  libcfdBinaryPath: string;
  /** Cloudflare Named Tunnel UUID or name. */
  tunnelId: string;
  /** Absolute path to Cloudflare credentials JSON file (<tunnelId>.json). */
  credentialsFile: string;
  /** Public hostname routed to this tunnel (e.g., magpie.ohmyai.de5.net). */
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

export type PreflightCheckId = "origin_alive" | "origin_auth_guard" | "config_and_port";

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

export type LogLevel = "info" | "warn" | "error" | "debug";

export type LogSource = "manager" | "engine" | "preflight" | "binary";

export interface LogEntry {
  id: number;
  timestamp: number;
  level: LogLevel;
  source: LogSource;
  message: string;
}

export interface TunnelSnapshot {
  phase: TunnelPhase;
  engineId: TunnelEngineId;
  pid: number | null;
  startedAt: number | null;
  uptimeMs: number;
  publicUrl: string | null;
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
}
