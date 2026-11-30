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
  // JWT tokens (header.payload.signature)
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[JWT_REDACTED]"],
  // Base64-encoded JSON tokens (e.g. Cloudflare remote-managed tunnel tokens starting with eyJ)
  [/\beyJ[A-Za-z0-9+/_-]{32,}={0,2}\b/g, "[TOKEN_REDACTED]"],
];

/**
 * Redacts API keys, tunnel secrets, bearer tokens, Cloudflare tunnel tokens, and JWTs
 * from log lines and error strings.
 */
export function redactSensitive(input: string): string {
  if (!input) return input;
  let output = input;
  for (const [pattern, replacement] of REDACTION_PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}

/**
 * Returns a defensive copy of TunnelConfig suitable for API responses.
 * Always strips `tunnelToken` so credentials are never echoed back to the browser.
 * Note: TunnelConfig also never stores plaintext Magpie API keys.
 */
export function cloneConfigForDisplay(config: TunnelConfig): TunnelConfig {
  return {
    ...config,
    tunnelToken: "",
  };
}
