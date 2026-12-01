import type { TunnelConfig } from "./types.js";

const REDACTION_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  // Magpie gateway API keys
  [/\bsk-magpie-key-[A-Za-z0-9._-]+\b/gi, "sk-magpie-key-[REDACTED]"],
  // Generic sk-* keys that might appear in request diagnostics
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, "sk-[REDACTED]"],
  // Authorization Bearer tokens
  [/(\bBearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[REDACTED]"],
  // x-api-key header values
  [/(\bx-api-key\s*[:=]\s*)[^\s,;'"`]+/gi, "$1[REDACTED]"],
  // Cloudflare TunnelSecret in JSON or YAML
  [/("?TunnelSecret"?\s*[:=]\s*"?)([^"\s,}]+)("?)/gi, "$1[REDACTED]$3"],
  // Cloudflare AccountTag / Tunnel token CLI flags and env vars
  [/(--token(?:=|\s+))([^\s'"]+)/gi, "$1[REDACTED]"],
  [/((?:CLOUDFLARE_)?TUNNEL_TOKEN\s*=\s*)([^\s'"]+)/gi, "$1[REDACTED]"],
  // Cloudflare Origin Cert PEM private keys
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[PRIVATE_KEY_REDACTED]"],
  // JWT tokens (header.payload.signature)
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[JWT_REDACTED]"],
  // Zero-binary worker-ws WebSocket subprotocol auth secret
  [/(\bdmt\.auth\.)[^\s,;'"`]+/gi, "$1[REDACTED]"],
  // Base64-encoded JSON tokens (e.g. Cloudflare remote-managed tunnel tokens starting with eyJ)
  [/\beyJ[A-Za-z0-9+/_-]{32,}={0,2}\b/g, "[TOKEN_REDACTED]"],
];

/**
 * Redacts API keys, tunnel secrets, bearer tokens, Cloudflare tunnel tokens, private keys,
 * and JWTs from log lines and error strings.
 */
export function redactSensitive(input: string, extraSecrets?: readonly string[]): string {
  if (!input) return input;
  let output = input;
  if (extraSecrets) {
    for (const secret of extraSecrets) {
      const trimmed = secret.trim();
      if (trimmed.length >= 6 && output.includes(trimmed)) {
        output = output.split(trimmed).join("[REDACTED]");
      }
    }
  }
  for (const [pattern, replacement] of REDACTION_PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}

/**
 * Produces a non-sensitive masked preview of a secret key for display badges
 * (e.g. "sk-mag••••9a1f"). Never exposes enough characters to recover the key.
 */
export function maskSecretPreview(secret: string): string | null {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 10) {
    return "••••••••";
  }
  const prefixLen = Math.min(6, Math.floor(trimmed.length / 4));
  return `${trimmed.slice(0, prefixLen)}••••${trimmed.slice(-4)}`;
}

/**
 * Returns a defensive copy of TunnelConfig suitable for GET API responses.
 * Always strips `tunnelToken` and `magpieApiKey` so credentials are never echoed passively.
 */
export function cloneConfigForDisplay(config: TunnelConfig): TunnelConfig {
  return {
    ...config,
    tunnelToken: "",
    workerSecret: "",
    magpieApiKey: "",
  };
}
