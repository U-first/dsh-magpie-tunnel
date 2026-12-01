import { access, constants, readFile } from "node:fs/promises";
import net from "node:net";
import { METRICS_PORT_RANGE } from "../shared/defaults.js";
import type {
  PreflightCheckResult,
  PreflightReport,
  TunnelConfig,
} from "../shared/types.js";
import { checkConfigCompleteness } from "../shared/validation.js";

export interface PreflightOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function isPortFree(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen(port, host, () => {
      server.close(() => resolve(true));
    });
  });
}

function allocateEphemeralPort(host = "127.0.0.1"): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, host, () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        const port = addr.port;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error("Failed to allocate ephemeral port")));
      }
    });
  });
}

/**
 * Picks an available localhost port for sidecar metrics, starting from preferredPort,
 * then scanning METRICS_PORT_RANGE, and finally falling back to an ephemeral port.
 */
export async function findAvailableMetricsPort(
  preferredPort: number = METRICS_PORT_RANGE.min,
): Promise<number> {
  const candidates: number[] = [preferredPort];
  for (let p = METRICS_PORT_RANGE.min; p <= METRICS_PORT_RANGE.max; p += 1) {
    if (p !== preferredPort) candidates.push(p);
  }
  for (const port of candidates) {
    if (await isPortFree(port)) {
      return port;
    }
  }
  return allocateEphemeralPort();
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

async function checkOriginAlive(
  config: TunnelConfig,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<PreflightCheckResult> {
  const start = Date.now();
  const probeUrl = `${config.originUrl.replace(/\/$/, "")}/v1/models`;
  try {
    const res = await fetchWithTimeout(
      fetchImpl,
      probeUrl,
      { method: "GET", headers: { accept: "application/json" } },
      timeoutMs,
    );
    return {
      id: "origin_alive",
      status: "pass",
      message: `Local Magpie gateway responded (HTTP ${res.status})`,
      detail: probeUrl,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      id: "origin_alive",
      status: "fail",
      message: `Local Magpie gateway is unreachable at ${config.originUrl}`,
      detail: `${probeUrl} -> ${reason}. Start Magpie locally before opening the tunnel.`,
      durationMs: Date.now() - start,
    };
  }
}

async function checkOriginAuthGuard(
  config: TunnelConfig,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<PreflightCheckResult> {
  const start = Date.now();
  const probeUrl = `${config.originUrl.replace(/\/$/, "")}/v1/models`;
  const hostHeader = config.hostname || "tunnel-preflight.invalid";
  try {
    const res = await fetchWithTimeout(
      fetchImpl,
      probeUrl,
      {
        method: "GET",
        headers: {
          accept: "application/json",
          "x-forwarded-for": "203.0.113.1",
          "cf-connecting-ip": "203.0.113.1",
          "x-real-ip": "203.0.113.1",
          host: hostHeader,
        },
      },
      timeoutMs,
    );

    if (res.status === 401 || res.status === 403) {
      return {
        id: "origin_auth_guard",
        status: "pass",
        message: `Origin enforces auth on proxied requests (HTTP ${res.status})`,
        detail: "Simulated external proxy headers without Authorization were rejected as expected.",
        durationMs: Date.now() - start,
      };
    }

    if (res.status >= 200 && res.status < 300) {
      if (config.allowInsecureOrigin) {
        return {
          id: "origin_auth_guard",
          status: "warn",
          message: `Origin returned HTTP ${res.status} without auth (bypassed via allowInsecureOrigin)`,
          detail:
            "WARNING: Your Magpie gateway accepted an unauthenticated proxied request. Turn off allowInsecureOrigin and verify MAGPIE_TRUST_PROXY is unset.",
          durationMs: Date.now() - start,
        };
      }
      return {
        id: "origin_auth_guard",
        status: "fail",
        message: `Security block: origin returned HTTP ${res.status} to an unauthenticated proxied request`,
        detail:
          "Refusing to expose an unprotected gateway to the internet. Ensure Magpie LAN sharing auth is enabled and MAGPIE_TRUST_PROXY is NOT trusting localhost blindly.",
        durationMs: Date.now() - start,
      };
    }

    return {
      id: "origin_auth_guard",
      status: "warn",
      message: `Origin returned unexpected HTTP ${res.status} during auth probe`,
      detail: `Endpoint ${probeUrl} did not return 401/403 or 200; verify Magpie route health.`,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      id: "origin_auth_guard",
      status: "fail",
      message: "Failed to verify origin auth guard",
      detail: reason,
      durationMs: Date.now() - start,
    };
  }
}

async function checkOriginAuthValid(
  config: TunnelConfig,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<PreflightCheckResult> {
  const apiKey = config.magpieApiKey.trim();
  if (!apiKey) {
    return {
      id: "origin_auth_valid",
      status: "skip",
      message: "Magpie API key not set in plugin (optional; add or auto-detect to verify key)",
      durationMs: 0,
    };
  }

  const start = Date.now();
  const probeUrl = `${config.originUrl.replace(/\/$/, "")}/v1/models`;
  const hostHeader = config.hostname || "tunnel-preflight.invalid";
  try {
    const res = await fetchWithTimeout(
      fetchImpl,
      probeUrl,
      {
        method: "GET",
        headers: {
          accept: "application/json",
          authorization: `Bearer ${apiKey}`,
          "x-forwarded-for": "203.0.113.1",
          "cf-connecting-ip": "203.0.113.1",
          "x-real-ip": "203.0.113.1",
          host: hostHeader,
        },
      },
      timeoutMs,
    );

    if (res.status >= 200 && res.status < 300) {
      const body = (await res.json().catch(() => null)) as { data?: unknown[] } | null;
      const count = body && Array.isArray(body.data) ? body.data.length : null;
      return {
        id: "origin_auth_valid",
        status: "pass",
        message:
          count !== null
            ? `Saved Magpie API key authenticated successfully (HTTP ${res.status}, ${count} models)`
            : `Saved Magpie API key authenticated successfully (HTTP ${res.status})`,
        detail: "Bearer authentication succeeded with external proxy headers.",
        durationMs: Date.now() - start,
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        id: "origin_auth_valid",
        status: "fail",
        message: `Saved Magpie API key was rejected by local Magpie (HTTP ${res.status})`,
        detail:
          "Check your Magpie gateway API key or click Auto-Detect to reload it from local DSH config.",
        durationMs: Date.now() - start,
      };
    }

    return {
      id: "origin_auth_valid",
      status: "warn",
      message: `Authenticated Magpie probe returned unexpected HTTP ${res.status}`,
      detail: probeUrl,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      id: "origin_auth_valid",
      status: "fail",
      message: "Failed to verify saved Magpie API key",
      detail: reason,
      durationMs: Date.now() - start,
    };
  }
}

async function checkConfigAndPort(
  config: TunnelConfig,
): Promise<{ check: PreflightCheckResult; selectedPort?: number }> {
  const start = Date.now();
  const completeness = checkConfigCompleteness(config);
  if (!completeness.complete) {
    const hint =
      config.engine === "worker-ws"
        ? "Use the built-in 1-Click Edge Worker Deploy Wizard (Zero-Binary) in Settings -> Magpie Tunnel, or switch to the Classic cloudflared engine."
        : config.tunnelMode === "token"
          ? "Paste your Cloudflare Dashboard Tunnel Token and ensure originUrl is set."
          : "Use the in-plugin Cloudflare Domain Wizard to bind your domain, or click Import ~/.cloudflared Config.";
    return {
      check: {
        id: "config_and_port",
        status: "fail",
        message: `Missing required tunnel configuration: ${completeness.missing.join(", ")}`,
        detail: hint,
        durationMs: Date.now() - start,
      },
    };
  }

  if (config.engine === "worker-ws") {
    const endpoint = config.workerUrl.trim() || `https://${config.hostname}`;
    return {
      check: {
        id: "config_and_port",
        status: "pass",
        message: "Configuration valid (worker-ws zero-binary engine; no local metrics port needed)",
        detail: `engine=worker-ws, endpoint=${endpoint}`,
        durationMs: Date.now() - start,
      },
    };
  }

  if (config.tunnelMode === "named") {
    try {
      await access(config.credentialsFile, constants.R_OK);
      const raw = await readFile(config.credentialsFile, "utf8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const hasSecret = typeof parsed.TunnelSecret === "string" && parsed.TunnelSecret.length > 0;
      const hasTunnelId = typeof parsed.TunnelID === "string" && parsed.TunnelID.length > 0;
      if (!hasSecret || !hasTunnelId) {
        return {
          check: {
            id: "config_and_port",
            status: "fail",
            message: "Credentials JSON is missing required TunnelID or TunnelSecret fields",
            detail: config.credentialsFile,
            durationMs: Date.now() - start,
          },
        };
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        check: {
          id: "config_and_port",
          status: "fail",
          message: "Tunnel credentials file is missing or unreadable",
          detail: `${config.credentialsFile} -> ${reason}`,
          durationMs: Date.now() - start,
        },
      };
    }
  }

  try {
    const selectedPort = await findAvailableMetricsPort(config.metricsPort);
    const shifted = selectedPort !== config.metricsPort;
    const modeDetail =
      config.tunnelMode === "token"
        ? `mode=token (remote-managed), hostname=${config.hostname || "<dashboard>"}, protocol=${config.protocol}`
        : `mode=named, hostname=${config.hostname}, protocol=${config.protocol}, credentials=OK`;
    return {
      selectedPort,
      check: {
        id: "config_and_port",
        status: shifted ? "warn" : "pass",
        message: shifted
          ? `Configuration valid (${config.tunnelMode}); preferred metrics port ${config.metricsPort} busy, using ${selectedPort}`
          : `Configuration valid (${config.tunnelMode}); metrics port ${selectedPort} is available`,
        detail: modeDetail,
        durationMs: Date.now() - start,
      },
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      check: {
        id: "config_and_port",
        status: "fail",
        message: "Unable to allocate a local metrics port",
        detail: reason,
        durationMs: Date.now() - start,
      },
    };
  }
}

/**
 * Runs the 4-gate preflight safety check before exposing local Magpie via Cloudflare Tunnel:
 *   1. Local Magpie alive check
 *   2. Unauthenticated proxied request 401/403 anti-naked-exposure guard
 *   3. Authenticated Magpie API key verification (when key is configured in plugin)
 *   4. Tunnel config, credentials JSON readability, and metrics port availability
 */
export async function runPreflight(
  config: TunnelConfig,
  options: PreflightOptions = {},
): Promise<PreflightReport> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 3_000;

  const checks: PreflightCheckResult[] = [];
  const alive = await checkOriginAlive(config, fetchImpl, timeoutMs);
  checks.push(alive);

  if (alive.status === "pass") {
    const authGuard = await checkOriginAuthGuard(config, fetchImpl, timeoutMs);
    checks.push(authGuard);
    const authValid = await checkOriginAuthValid(config, fetchImpl, timeoutMs);
    checks.push(authValid);
  } else {
    checks.push({
      id: "origin_auth_guard",
      status: "skip",
      message: "Skipped auth guard because local Magpie gateway is not reachable",
      durationMs: 0,
    });
    checks.push({
      id: "origin_auth_valid",
      status: "skip",
      message: "Skipped Magpie key verification because local Magpie gateway is not reachable",
      durationMs: 0,
    });
  }

  const configPort = await checkConfigAndPort(config);
  checks.push(configPort.check);

  const ok = checks.every((c) => c.status !== "fail");
  return {
    ok,
    checkedAt: Date.now(),
    selectedMetricsPort: configPort.selectedPort,
    checks,
  };
}
