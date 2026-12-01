import { DEFAULT_CONFIG } from "./defaults.js";
import type {
  BinaryStrategy,
  EdgeIpVersion,
  TunnelConfig,
  TunnelEngineId,
  TunnelMode,
  TunnelProtocol,
} from "./types.js";

const VALID_MODES = new Set<TunnelMode>(["named", "token"]);
const VALID_ENGINES = new Set<TunnelEngineId>(["worker-ws", "cloudflared"]);
const VALID_STRATEGIES = new Set<BinaryStrategy>(["auto", "managed", "system"]);
const VALID_PROTOCOLS = new Set<TunnelProtocol>(["http2", "quic", "auto"]);
const VALID_IP_VERSIONS = new Set<EdgeIpVersion>(["auto", "4", "6"]);

const HOSTNAME_RE =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

const CLOUDFLARE_LOGIN_URL_RE = /(https:\/\/dash\.cloudflare\.com\/argotunnel[^\s"'<>]+)/i;

/**
 * Normalizes a user-entered hostname (strips scheme, path, port, whitespace).
 */
export function normalizeHostname(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const withoutScheme = trimmed.replace(/^https?:\/\//i, "");
  const hostPart = withoutScheme.split(/[/?#]/, 1)[0] ?? "";
  return hostPart.replace(/\.$/, "").replace(/:\d+$/, "").replace(/\.$/, "").toLowerCase();
}

/**
 * Extracts a Cloudflare browser login authorization URL from `cloudflared tunnel login` output.
 */
export function extractCloudflareLoginUrl(line: string): string | null {
  if (!line) return null;
  const match = line.match(CLOUDFLARE_LOGIN_URL_RE);
  return match?.[1] ?? null;
}

/**
 * Produces a clean Cloudflare tunnel name derived from a hostname or custom name.
 */
export function sanitizeTunnelName(raw: string, fallback = "dsh-magpie"): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (!cleaned) return fallback;
  return cleaned.slice(0, 48);
}

/**
 * Normalizes a local origin URL (must be http:// or https://).
 */
export function normalizeOriginUrl(
  raw: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "originUrl cannot be empty" };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: `Invalid originUrl: ${trimmed}` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "originUrl must start with http:// or https://" };
  }
  return { ok: true, value: `${parsed.protocol}//${parsed.host}` };
}

export function isValidHostname(hostname: string): boolean {
  return HOSTNAME_RE.test(hostname);
}

export function buildPublicUrl(hostname: string): string | null {
  const normalized = normalizeHostname(hostname);
  if (!normalized || !isValidHostname(normalized)) return null;
  return `https://${normalized}`;
}

export type ValidationResult =
  | { ok: true; config: TunnelConfig }
  | { ok: false; errors: string[] };

/**
 * Validates and merges a partial configuration update onto a base TunnelConfig.
 * Note on `tunnelToken` and `magpieApiKey`: an empty string preserves the existing persisted
 * secret unless `clearTunnelToken: true` / `clearMagpieApiKey: true` is explicitly passed.
 */
export function validateConfigPatch(
  input: unknown,
  base: TunnelConfig = { ...DEFAULT_CONFIG },
): ValidationResult {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["Configuration payload must be a JSON object"] };
  }

  const patch = input as Record<string, unknown>;
  const next: TunnelConfig = { ...base };
  const errors: string[] = [];

  if ("tunnelMode" in patch && patch.tunnelMode !== undefined) {
    if (typeof patch.tunnelMode === "string" && VALID_MODES.has(patch.tunnelMode as TunnelMode)) {
      next.tunnelMode = patch.tunnelMode as TunnelMode;
    } else {
      errors.push(`Invalid tunnelMode: ${String(patch.tunnelMode)}`);
    }
  }

  if ("engine" in patch && patch.engine !== undefined) {
    if (typeof patch.engine === "string" && VALID_ENGINES.has(patch.engine as TunnelEngineId)) {
      next.engine = patch.engine as TunnelEngineId;
    } else {
      errors.push(`Invalid engine: ${String(patch.engine)}`);
    }
  }

  if ("binaryStrategy" in patch && patch.binaryStrategy !== undefined) {
    if (
      typeof patch.binaryStrategy === "string" &&
      VALID_STRATEGIES.has(patch.binaryStrategy as BinaryStrategy)
    ) {
      next.binaryStrategy = patch.binaryStrategy as BinaryStrategy;
    } else {
      errors.push(`Invalid binaryStrategy: ${String(patch.binaryStrategy)}`);
    }
  }

  if ("autoInstallBinary" in patch && patch.autoInstallBinary !== undefined) {
    if (typeof patch.autoInstallBinary === "boolean") {
      next.autoInstallBinary = patch.autoInstallBinary;
    } else {
      errors.push("autoInstallBinary must be a boolean");
    }
  }

  if ("customBinaryPath" in patch && patch.customBinaryPath !== undefined) {
    if (typeof patch.customBinaryPath === "string") {
      next.customBinaryPath = patch.customBinaryPath.trim();
    } else {
      errors.push("customBinaryPath must be a string");
    }
  }

  if ("workerUrl" in patch && patch.workerUrl !== undefined) {
    if (typeof patch.workerUrl === "string") {
      const cleaned = patch.workerUrl.trim();
      if (!cleaned) {
        next.workerUrl = "";
      } else {
        try {
          const parsed = new URL(cleaned);
          if (
            parsed.protocol !== "https:" &&
            parsed.protocol !== "http:" &&
            parsed.protocol !== "wss:" &&
            parsed.protocol !== "ws:"
          ) {
            errors.push("workerUrl must use https://, http://, wss://, or ws://");
          } else {
            next.workerUrl = cleaned.replace(/\/+$/, "");
          }
        } catch {
          errors.push(`Invalid workerUrl: ${cleaned}`);
        }
      }
    } else {
      errors.push("workerUrl must be a string");
    }
  }

  if (patch.clearWorkerSecret === true) {
    next.workerSecret = "";
  } else if ("workerSecret" in patch && patch.workerSecret !== undefined) {
    if (typeof patch.workerSecret === "string") {
      const cleaned = patch.workerSecret.trim();
      if (cleaned) {
        if (/\s/.test(cleaned)) {
          errors.push("workerSecret must not contain whitespace or line breaks");
        } else {
          next.workerSecret = cleaned;
        }
      }
      // Empty string intentionally preserves existing persisted secret (masked in GET APIs).
    } else {
      errors.push("workerSecret must be a string");
    }
  }

  if (patch.clearTunnelToken === true) {
    next.tunnelToken = "";
  } else if ("tunnelToken" in patch && patch.tunnelToken !== undefined) {
    if (typeof patch.tunnelToken === "string") {
      const cleaned = patch.tunnelToken.trim();
      if (cleaned) {
        if (/\s/.test(cleaned)) {
          errors.push("tunnelToken must not contain whitespace or line breaks");
        } else {
          next.tunnelToken = cleaned;
        }
      }
      // Empty string intentionally preserves existing persisted token (masked in API responses).
    } else {
      errors.push("tunnelToken must be a string");
    }
  }

  if (patch.clearMagpieApiKey === true) {
    next.magpieApiKey = "";
  } else if ("magpieApiKey" in patch && patch.magpieApiKey !== undefined) {
    if (typeof patch.magpieApiKey === "string") {
      const cleaned = patch.magpieApiKey.trim();
      if (cleaned) {
        if (/\s/.test(cleaned)) {
          errors.push("magpieApiKey must not contain whitespace or line breaks");
        } else {
          next.magpieApiKey = cleaned;
        }
      }
      // Empty string intentionally preserves existing persisted Magpie API key.
    } else {
      errors.push("magpieApiKey must be a string");
    }
  }

  if ("tunnelId" in patch && patch.tunnelId !== undefined) {
    if (typeof patch.tunnelId === "string") {
      const cleaned = patch.tunnelId.trim();
      if (cleaned && !/^[A-Za-z0-9._-]+$/.test(cleaned)) {
        errors.push("tunnelId contains unsupported characters");
      } else {
        next.tunnelId = cleaned;
      }
    } else {
      errors.push("tunnelId must be a string");
    }
  }

  if ("credentialsFile" in patch && patch.credentialsFile !== undefined) {
    if (typeof patch.credentialsFile === "string") {
      next.credentialsFile = patch.credentialsFile.trim();
    } else {
      errors.push("credentialsFile must be a string");
    }
  }

  if ("hostname" in patch && patch.hostname !== undefined) {
    if (typeof patch.hostname === "string") {
      const normalized = normalizeHostname(patch.hostname);
      if (normalized && !isValidHostname(normalized)) {
        errors.push(`Invalid hostname: ${patch.hostname}`);
      } else {
        next.hostname = normalized;
      }
    } else {
      errors.push("hostname must be a string");
    }
  }

  if ("originUrl" in patch && patch.originUrl !== undefined) {
    if (typeof patch.originUrl === "string") {
      const res = normalizeOriginUrl(patch.originUrl);
      if (res.ok) {
        next.originUrl = res.value;
      } else {
        errors.push(res.error);
      }
    } else {
      errors.push("originUrl must be a string");
    }
  }

  if ("protocol" in patch && patch.protocol !== undefined) {
    if (typeof patch.protocol === "string" && VALID_PROTOCOLS.has(patch.protocol as TunnelProtocol)) {
      next.protocol = patch.protocol as TunnelProtocol;
    } else {
      errors.push(`Invalid protocol: ${String(patch.protocol)}`);
    }
  }

  if ("metricsPort" in patch && patch.metricsPort !== undefined) {
    const port = Number(patch.metricsPort);
    if (Number.isInteger(port) && port >= 1024 && port <= 65535) {
      next.metricsPort = port;
    } else {
      errors.push("metricsPort must be an integer between 1024 and 65535");
    }
  }

  if ("autoStart" in patch && patch.autoStart !== undefined) {
    if (typeof patch.autoStart === "boolean") {
      next.autoStart = patch.autoStart;
    } else {
      errors.push("autoStart must be a boolean");
    }
  }

  if ("allowInsecureOrigin" in patch && patch.allowInsecureOrigin !== undefined) {
    if (typeof patch.allowInsecureOrigin === "boolean") {
      next.allowInsecureOrigin = patch.allowInsecureOrigin;
    } else {
      errors.push("allowInsecureOrigin must be a boolean");
    }
  }

  if ("edgeIpVersion" in patch && patch.edgeIpVersion !== undefined) {
    if (
      typeof patch.edgeIpVersion === "string" &&
      VALID_IP_VERSIONS.has(patch.edgeIpVersion as EdgeIpVersion)
    ) {
      next.edgeIpVersion = patch.edgeIpVersion as EdgeIpVersion;
    } else {
      errors.push(`Invalid edgeIpVersion: ${String(patch.edgeIpVersion)}`);
    }
  }

  if ("noTlsVerify" in patch && patch.noTlsVerify !== undefined) {
    if (typeof patch.noTlsVerify === "boolean") {
      next.noTlsVerify = patch.noTlsVerify;
    } else {
      errors.push("noTlsVerify must be a boolean");
    }
  }

  if ("readyTimeoutMs" in patch && patch.readyTimeoutMs !== undefined) {
    const ms = Number(patch.readyTimeoutMs);
    if (Number.isInteger(ms) && ms >= 1_000 && ms <= 120_000) {
      next.readyTimeoutMs = ms;
    } else {
      errors.push("readyTimeoutMs must be an integer between 1000 and 120000");
    }
  }

  if ("healthCheckIntervalMs" in patch && patch.healthCheckIntervalMs !== undefined) {
    const ms = Number(patch.healthCheckIntervalMs);
    if (Number.isInteger(ms) && ms >= 2_000 && ms <= 300_000) {
      next.healthCheckIntervalMs = ms;
    } else {
      errors.push("healthCheckIntervalMs must be an integer between 2000 and 300000");
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, config: next };
}

/**
 * Checks whether all required fields needed to start the tunnel are populated
 * for the currently active `tunnelMode`.
 */
export function checkConfigCompleteness(config: TunnelConfig): {
  complete: boolean;
  missing: string[];
} {
  const missing: string[] = [];
  if (!config.originUrl.trim()) {
    missing.push("originUrl");
  }

  if (config.engine === "worker-ws") {
    const hasEndpoint =
      Boolean(config.workerUrl.trim()) ||
      (Boolean(config.hostname.trim()) && isValidHostname(config.hostname));
    if (!hasEndpoint) {
      missing.push("workerUrl");
    }
    if (!config.workerSecret.trim()) {
      missing.push("workerSecret");
    }
  } else if (config.tunnelMode === "token") {
    if (!config.tunnelToken.trim()) {
      missing.push("tunnelToken");
    }
  } else if (config.tunnelMode === "named") {
    if (!config.tunnelId.trim()) missing.push("tunnelId");
    if (!config.credentialsFile.trim()) missing.push("credentialsFile");
    if (!config.hostname.trim() || !isValidHostname(config.hostname)) missing.push("hostname");
  }

  return {
    complete: missing.length === 0,
    missing,
  };
}
