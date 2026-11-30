import type { CloudflareAuthStatus, DownloadProgress, TunnelConfig } from "./types.js";

export const PACKAGE_ID = "dsh-magpie-tunnel";
export const PLUGIN_VERSION = "0.3.1";
export const API_PREFIX = "/dsh-magpie-tunnel";
export const TOOL_STATUS_NAME = "magpie_tunnel_status";

export const METRICS_PORT_RANGE = {
  min: 20241,
  max: 20260,
} as const;

export const MAX_LOG_ENTRIES = 400;

export const DEFAULT_CONFIG: Readonly<TunnelConfig> = Object.freeze({
  tunnelMode: "named",
  engine: "cloudflared",
  binaryStrategy: "auto",
  autoInstallBinary: true,
  customBinaryPath: "",
  libcfdBinaryPath: "",
  libcfdReleaseUrl: "",
  tunnelToken: "",
  magpieApiKey: "",
  tunnelId: "",
  credentialsFile: "",
  hostname: "",
  originUrl: "http://127.0.0.1:3425",
  protocol: "http2",
  metricsPort: METRICS_PORT_RANGE.min,
  autoStart: false,
  allowInsecureOrigin: false,
  edgeIpVersion: "auto",
  noTlsVerify: false,
  readyTimeoutMs: 25_000,
  healthCheckIntervalMs: 15_000,
});

export function createIdleDownloadProgress(): DownloadProgress {
  return {
    state: "idle",
    bytesReceived: 0,
    bytesTotal: null,
    percent: null,
    updatedAt: Date.now(),
  };
}

export function createIdleCloudflareAuthStatus(): CloudflareAuthStatus {
  return {
    phase: "idle",
    hasOriginCert: false,
    certSource: "none",
    certPath: null,
    loginUrl: null,
    error: null,
    updatedAt: Date.now(),
  };
}
