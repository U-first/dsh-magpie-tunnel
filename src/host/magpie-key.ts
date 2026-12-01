import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { maskSecretPreview, redactSensitive } from "../shared/redact.js";
import type { MagpieKeyDetectResult, PublicVerifyResult } from "../shared/types.js";
import { httpsGetViaDoH } from "./net/doh-resolver.js";

export interface MagpieKeyDetectOptions {
  dshHomeDir?: string;
  env?: NodeJS.ProcessEnv;
}

export interface InternalMagpieKeyDetection extends MagpieKeyDetectResult {
  key: string | null;
}

function unquoteEnvValue(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Extracts `magpie.apiKeyEnv` from `~/.dsh/settings.yaml` without external YAML dependencies.
 */
function parseApiKeyEnvFromSettingsYaml(yamlText: string): string | null {
  const lines = yamlText.split(/\r?\n/);
  let inMagpieBlock = false;
  let magpieIndent = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const indent = rawLine.length - rawLine.trimStart().length;
    if (!inMagpieBlock) {
      if (/^magpie\s*:/i.test(trimmed)) {
        inMagpieBlock = true;
        magpieIndent = indent;
      }
      continue;
    }

    if (indent <= magpieIndent) {
      inMagpieBlock = false;
      if (/^magpie\s*:/i.test(trimmed)) {
        inMagpieBlock = true;
        magpieIndent = indent;
      }
      continue;
    }

    const match = trimmed.match(/^apiKeyEnv\s*:\s*(.+)$/);
    if (match?.[1]) {
      const val = unquoteEnvValue(match[1].replace(/\s+#.*$/, ""));
      if (val && /^[A-Z0-9_]+$/i.test(val)) {
        return val;
      }
    }
  }
  return null;
}

function parseDotEnvValue(envText: string, keyName: string): string | null {
  const lines = envText.split(/\r?\n/);
  const escaped = keyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^(?:export\\s+)?${escaped}\\s*=\\s*(.+)$`);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(re);
    if (match?.[1]) {
      const value = unquoteEnvValue(match[1]);
      if (value) return value;
    }
  }
  return null;
}

/**
 * Auto-detects the local Magpie gateway API key from standard DSH locations:
 *  1. Process environment (`MAGPIE_GATEWAY_KEY` or `magpie.apiKeyEnv` from `~/.dsh/settings.yaml`)
 *  2. `~/.dsh/.env`
 *  3. `~/.dsh/openai-gateway/api-key`
 */
export async function detectLocalMagpieApiKey(
  options: MagpieKeyDetectOptions = {},
): Promise<InternalMagpieKeyDetection> {
  const dshHome = options.dshHomeDir ?? path.join(os.homedir(), ".dsh");
  const env = options.env ?? process.env;

  const candidateEnvVars = new Set<string>(["MAGPIE_GATEWAY_KEY"]);

  try {
    const settingsYaml = await readFile(path.join(dshHome, "settings.yaml"), "utf8");
    const configuredEnv = parseApiKeyEnvFromSettingsYaml(settingsYaml);
    if (configuredEnv) {
      candidateEnvVars.add(configuredEnv);
    }
  } catch {
    // settings.yaml is optional
  }

  for (const envName of candidateEnvVars) {
    const fromEnv = env[envName]?.trim();
    if (fromEnv && !/\s/.test(fromEnv)) {
      return {
        found: true,
        key: fromEnv,
        source: `env:${envName}`,
        maskedPreview: maskSecretPreview(fromEnv),
      };
    }
  }

  const dotEnvPath = path.join(dshHome, ".env");
  try {
    const dotEnvText = await readFile(dotEnvPath, "utf8");
    for (const envName of candidateEnvVars) {
      const fromDotEnv = parseDotEnvValue(dotEnvText, envName);
      if (fromDotEnv && !/\s/.test(fromDotEnv)) {
        return {
          found: true,
          key: fromDotEnv,
          source: `~/.dsh/.env (${envName})`,
          maskedPreview: maskSecretPreview(fromDotEnv),
        };
      }
    }
  } catch {
    // ~/.dsh/.env is optional
  }

  const gatewayKeyPath = path.join(dshHome, "openai-gateway", "api-key");
  try {
    const rawKey = (await readFile(gatewayKeyPath, "utf8")).trim();
    if (rawKey && !/\s/.test(rawKey)) {
      return {
        found: true,
        key: rawKey,
        source: "~/.dsh/openai-gateway/api-key",
        maskedPreview: maskSecretPreview(rawKey),
      };
    }
  } catch {
    // fallback file optional
  }

  return {
    found: false,
    key: null,
    source: null,
    maskedPreview: null,
  };
}

export interface PublicVerifyOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * End-to-end live probe of the public tunnel URL:
 *  1. Unauthenticated GET /v1/models -> expects HTTP 401/403 (confirms anti-naked protection)
 *  2. Authenticated GET /v1/models (when magpieApiKey is set) -> expects HTTP 200 and counts models
 */
export async function verifyPublicEndpoint(
  publicUrl: string,
  magpieApiKey: string,
  options: PublicVerifyOptions = {},
): Promise<PublicVerifyResult> {
  const usesCustomFetch = typeof options.fetchImpl === "function";
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;
  const base = publicUrl.replace(/\/$/, "");
  const modelsUrl = `${base}/v1/models`;
  const start = Date.now();

  const requestModels = async (
    headers: Record<string, string>,
  ): Promise<{ status: number; bodyText: string }> => {
    try {
      const res = await fetchWithTimeout(fetchImpl, modelsUrl, { method: "GET", headers }, timeoutMs);
      return { status: res.status, bodyText: await res.text() };
    } catch (err) {
      if (!usesCustomFetch && modelsUrl.startsWith("https://")) {
        const { response } = await httpsGetViaDoH(modelsUrl, { headers, timeoutMs });
        return { status: response.status, bodyText: response.body };
      }
      throw err;
    }
  };

  let unauthStatus: number | null = null;
  let unauthBlocked = false;
  let authStatus: number | null = null;
  let authOk = false;
  let modelCount: number | null = null;

  try {
    const unauthRes = await requestModels({ accept: "application/json" });
    unauthStatus = unauthRes.status;
    unauthBlocked = unauthStatus === 401 || unauthStatus === 403;
  } catch (err) {
    const msg = redactSensitive(err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      checkedAt: Date.now(),
      publicUrl: base,
      unauthStatus: null,
      unauthBlocked: false,
      authStatus: null,
      authOk: false,
      modelCount: null,
      latencyMs: Date.now() - start,
      detail: `Public endpoint unreachable: ${msg}`,
    };
  }

  const cleanedKey = magpieApiKey.trim();
  if (cleanedKey) {
    try {
      const authRes = await requestModels({
        accept: "application/json",
        authorization: `Bearer ${cleanedKey}`,
      });
      authStatus = authRes.status;
      authOk = authStatus >= 200 && authStatus < 300;
      if (authOk) {
        const body = (() => {
          try {
            return JSON.parse(authRes.bodyText) as { data?: unknown[] };
          } catch {
            return null;
          }
        })();
        if (body && Array.isArray(body.data)) {
          modelCount = body.data.length;
        }
      }
    } catch (err) {
      const msg = redactSensitive(err instanceof Error ? err.message : String(err));
      return {
        ok: false,
        checkedAt: Date.now(),
        publicUrl: base,
        unauthStatus,
        unauthBlocked,
        authStatus: null,
        authOk: false,
        modelCount: null,
        latencyMs: Date.now() - start,
        detail: `Authenticated public probe failed: ${msg}`,
      };
    }
  }

  const latencyMs = Date.now() - start;
  const ok = cleanedKey ? unauthBlocked && authOk : unauthBlocked;

  const parts: string[] = [];
  if (unauthBlocked) {
    parts.push(`Unauth blocked (HTTP ${unauthStatus})`);
  } else {
    parts.push(`WARNING: Unauth returned HTTP ${unauthStatus} (expected 401/403)`);
  }
  if (cleanedKey) {
    if (authOk) {
      parts.push(
        modelCount !== null
          ? `Key auth OK (HTTP ${authStatus}, ${modelCount} models)`
          : `Key auth OK (HTTP ${authStatus})`,
      );
    } else {
      parts.push(`Key auth FAILED (HTTP ${authStatus})`);
    }
  } else {
    parts.push("Add Magpie API Key to also test authenticated /v1/models");
  }

  return {
    ok,
    checkedAt: Date.now(),
    publicUrl: base,
    unauthStatus,
    unauthBlocked,
    authStatus,
    authOk,
    modelCount,
    latencyMs,
    detail: parts.join(" · "),
  };
}
