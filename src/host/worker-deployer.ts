import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getEmbeddedEdgeWorkerSource } from "../edge/embedded.js";
import { PROTOCOL_VERSION } from "../protocol/index.js";
import { redactSensitive } from "../shared/redact.js";
import type {
  CloudflareAccountSummary,
  CloudflareZoneSummary,
  LogLevel,
  WorkerDeployRequest,
  WorkerDeployResult,
  WorkerDeployStep,
  WorkerInspectRequest,
  WorkerInspectResult,
} from "../shared/types.js";
import { isValidHostname, normalizeHostname } from "../shared/validation.js";
import {
  httpsGetViaDoH,
  httpsRequestDirectOrProxy,
  isWorkersDevHostname,
} from "./net/doh-resolver.js";
import { detectSystemProxy } from "./net/proxy-env.js";

const DEFAULT_CF_API_BASE = "https://api.cloudflare.com/client/v4";
const DEFAULT_SCRIPT_NAME = "dsh-magpie-tunnel";
const DEFAULT_COMPATIBILITY_DATE = "2025-05-01";
const WORKER_MAIN_MODULE = "worker.mjs";
const DO_BINDING_NAME = "TUNNEL_DO";
const DO_CLASS_NAME = "TunnelDurableObject";
const DO_MIGRATION_TAG = "v1";
const SECRET_BINDING_NAME = "TUNNEL_SECRET";
const SCRIPT_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export interface WorkerDeployerOptions {
  fetchImpl?: typeof fetch;
  apiBaseUrl?: string;
  /** Override Edge Worker ESM bundle text (defaults to build-time embedded bundle). */
  workerSource?: string;
  /** Deterministic secret generator for tests (defaults to 256-bit base64url). */
  generateSecret?: () => string;
  /** Timeout for post-deploy `/_dmt/health` probe in ms (default: 5_000). */
  healthTimeoutMs?: number;
}

interface CfApiErrorItem {
  code?: number;
  message?: string;
}

interface CfApiEnvelope<T> {
  success?: boolean;
  result?: T;
  errors?: CfApiErrorItem[];
}

export interface WorkerDeployExecution {
  result: WorkerDeployResult;
  /** Freshly generated or preserved TUNNEL_SECRET to persist in local ConfigStore (never exposed in HTTP responses). */
  workerSecret?: string;
}

function defaultGenerateSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function sanitizeScriptName(raw?: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = (raw ?? "").trim().toLowerCase();
  if (!trimmed) {
    return { ok: true, value: DEFAULT_SCRIPT_NAME };
  }
  if (!SCRIPT_NAME_RE.test(trimmed)) {
    return {
      ok: false,
      error:
        "Worker script name must be 1–63 lowercase alphanumeric characters or hyphens, starting and ending with a letter or digit.",
    };
  }
  return { ok: true, value: trimmed };
}

/**
 * Selects the most specific Cloudflare zone matching `hostname`
 * (e.g. `magpie.sub.example.com` prefers `sub.example.com` over `example.com`).
 */
export function findMatchingZone(
  hostname: string,
  zones: readonly CloudflareZoneSummary[],
): CloudflareZoneSummary | null {
  const normalized = hostname.toLowerCase();
  let best: CloudflareZoneSummary | null = null;
  for (const zone of zones) {
    const z = zone.name.toLowerCase();
    if (normalized === z || normalized.endsWith(`.${z}`)) {
      if (!best || z.length > best.name.length) {
        best = zone;
      }
    }
  }
  return best;
}

function formatCfErrors(status: number, errors?: CfApiErrorItem[], fallbackText?: string): string {
  if (Array.isArray(errors) && errors.length > 0) {
    const joined = errors
      .map((e) => {
        const code = e.code !== undefined ? `[${e.code}] ` : "";
        return `${code}${e.message ?? "Unknown Cloudflare error"}`;
      })
      .join("; ");
    return `Cloudflare API HTTP ${status}: ${joined}`;
  }
  if (fallbackText?.trim()) {
    return `Cloudflare API HTTP ${status}: ${fallbackText.trim().slice(0, 220)}`;
  }
  return `Cloudflare API HTTP ${status}`;
}

function isMigrationAlreadyAppliedError(message: string): boolean {
  return /already\s+(applied|exists|migrated)|migration\s+tag.*already|duplicate\s+migration|old_tag/i.test(
    message,
  );
}

function isMigrationRequiredError(message: string): boolean {
  return /migration|durable\s+object\s+class.*not\s+found|must\s+be\s+created\s+with\s+a\s+migration|new_sqlite_classes|new_classes/i.test(
    message,
  );
}

function isWorkersSubdomainMissingError(message: string): boolean {
  return /\[10063\]|need\s+a\s+workers\.dev\s+subdomain|workers\.dev\s+subdomain\s+in\s+order/i.test(
    message,
  );
}

function isDnsRecordConflictError(status: number, message: string): boolean {
  return (
    status === 409 ||
    /\[100117\]|externally\s+managed\s+dns\s+records|already\s+has\s+.*dns\s+records/i.test(message)
  );
}

function buildWorkersDashboardUrl(accountId: string): string {
  return `https://dash.cloudflare.com/${encodeURIComponent(accountId)}/workers-and-pages`;
}

function buildZoneDnsDashboardUrl(accountId: string, zoneName: string): string {
  return `https://dash.cloudflare.com/${encodeURIComponent(accountId)}/${encodeURIComponent(zoneName)}/dns/records`;
}

const DEFAULT_SUBDOMAIN_PREFIXES = ["magpie", "relay", "ws", "tunnel", "api"] as const;

export function pickConflictFreeHostname(
  zoneName: string,
  options: {
    avoidHostnames?: Iterable<string>;
    existingScriptDomains?: Iterable<string>;
  } = {},
): string {
  const normalizedZone = zoneName.trim().toLowerCase().replace(/\.+$/, "");
  const avoid = new Set<string>();
  if (options.avoidHostnames) {
    for (const h of options.avoidHostnames) {
      const cleaned = h.trim().toLowerCase().replace(/\.+$/, "");
      if (cleaned) avoid.add(cleaned);
    }
  }

  // Prefer reusing an existing Workers Custom Domain already bound to this script in the same zone
  // unless it was explicitly avoided.
  if (options.existingScriptDomains) {
    for (const raw of options.existingScriptDomains) {
      const h = raw.trim().toLowerCase().replace(/\.+$/, "");
      if (h && !avoid.has(h) && (h === normalizedZone || h.endsWith(`.${normalizedZone}`))) {
        return h;
      }
    }
  }

  for (const prefix of DEFAULT_SUBDOMAIN_PREFIXES) {
    const candidate = `${prefix}.${normalizedZone}`;
    if (!avoid.has(candidate)) {
      return candidate;
    }
  }

  for (let i = 2; i <= 9; i += 1) {
    const candidate = `magpie${i}.${normalizedZone}`;
    if (!avoid.has(candidate)) {
      return candidate;
    }
  }
  return `magpie-${randomBytes(2).toString("hex")}.${normalizedZone}`;
}

function deriveCandidateSubdomain(accountId: string): string {
  const clean = accountId.toLowerCase().replace(/[^a-z0-9]/g, "");
  const suffix = clean.slice(0, 10) || randomBytes(4).toString("hex");
  return `dsh-${suffix}`;
}

function formatNetworkError(err: unknown): string {
  if (!(err instanceof Error)) {
    return String(err);
  }
  const parts: string[] = [];
  const main = err.message?.trim();
  if (main) parts.push(main);
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const c = cause as { code?: unknown; message?: unknown };
    const code = typeof c.code === "string" && c.code.trim() ? c.code.trim() : "";
    const msg = typeof c.message === "string" && c.message.trim() ? c.message.trim() : "";
    if (code && msg && !msg.includes(code)) {
      parts.push(`${code}: ${msg}`);
    } else if (msg) {
      parts.push(msg);
    } else if (code) {
      parts.push(code);
    }
  } else if (typeof cause === "string" && cause.trim()) {
    parts.push(cause.trim());
  }
  return parts.join(" — ") || "network error";
}

async function serializeNodeRequestPayload(
  baseHeaders: Record<string, string>,
  init: { jsonBody?: unknown; formData?: FormData },
): Promise<{ headers: Record<string, string>; body?: string | Buffer }> {
  const headers: Record<string, string> = { ...baseHeaders, connection: "close" };
  if (init.formData) {
    const serialized = new Response(init.formData);
    const contentType = serialized.headers.get("content-type");
    if (contentType) headers["content-type"] = contentType;
    const buf = Buffer.from(await serialized.arrayBuffer());
    headers["content-length"] = String(buf.byteLength);
    return { headers, body: buf };
  }
  if (init.jsonBody !== undefined) {
    const json = JSON.stringify(init.jsonBody);
    headers["content-type"] = "application/json";
    headers["content-length"] = String(Buffer.byteLength(json, "utf8"));
    return { headers, body: json };
  }
  return { headers };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

async function loadFallbackDiskWorkerSource(): Promise<string> {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(here, "..", "..", "lib", "edge-worker.js"),
      path.resolve(here, "edge-worker.js"),
    ];
    for (const candidate of candidates) {
      try {
        const content = await readFile(candidate, "utf8");
        if (content.trim()) return content;
      } catch {
        // Try next candidate.
      }
    }
  } catch {
    // Ignore fallback resolution error.
  }
  return "";
}

/**
 * Pure Node 22 REST API deployer for the zero-binary `worker-ws` Edge Worker.
 * Uploads the embedded ~15 KB ESM bundle + SQLite Hibernatable Durable Object
 * (Free-plan compatible!) + `TUNNEL_SECRET` + Custom Domain / `workers.dev`
 * directly via Cloudflare API v4 without requiring `wrangler` or `cloudflared`.
 */
export class CloudflareWorkerDeployer {
  private readonly fetchImpl: typeof fetch;
  private readonly usesCustomFetch: boolean;
  private readonly apiBaseUrl: string;
  private readonly workerSourceOverride?: string;
  private readonly generateSecret: () => string;
  private readonly healthTimeoutMs: number;

  constructor(options: WorkerDeployerOptions = {}) {
    this.usesCustomFetch = typeof options.fetchImpl === "function";
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_CF_API_BASE).replace(/\/+$/, "");
    this.workerSourceOverride = options.workerSource;
    this.generateSecret = options.generateSecret ?? defaultGenerateSecret;
    this.healthTimeoutMs = options.healthTimeoutMs ?? 5_000;
  }

  private async cfRequest<T>(
    apiToken: string,
    method: string,
    endpoint: string,
    init: { jsonBody?: unknown; formData?: FormData; extraSecrets?: string[] } = {},
  ): Promise<{ ok: true; status: number; result: T } | { ok: false; status: number; error: string }> {
    const url = `${this.apiBaseUrl}${endpoint}`;
    const headers: Record<string, string> = {
      authorization: `Bearer ${apiToken}`,
      accept: "application/json",
    };
    let body: BodyInit | undefined;
    if (init.formData) {
      body = init.formData;
    } else if (init.jsonBody !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(init.jsonBody);
    }

    const secrets = [apiToken, ...(init.extraSecrets ?? [])];

    const parseEnvelope = (
      status: number,
      text: string,
    ): { ok: true; status: number; result: T } | { ok: false; status: number; error: string } => {
      let parsed: CfApiEnvelope<T> | null = null;
      try {
        parsed = JSON.parse(text) as CfApiEnvelope<T>;
      } catch {
        parsed = null;
      }

      if (status >= 200 && status < 300 && parsed && parsed.success !== false) {
        return { ok: true, status, result: parsed.result as T };
      }

      const rawError = formatCfErrors(status, parsed?.errors, text);
      return { ok: false, status, error: redactSensitive(rawError, secrets) };
    };

    try {
      const fetchOpts: RequestInit = { method, headers, body };
      if (!this.usesCustomFetch && typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
        fetchOpts.signal = AbortSignal.timeout(25_000);
      }
      const res = await this.fetchImpl(url, fetchOpts);
      const text = await res.text();
      return parseEnvelope(res.status, text);
    } catch (err) {
      const attemptErrors: string[] = [formatNetworkError(err)];

      // In real runtime (non-mocked fetch), transient undici keep-alive socket resets
      // (e.g. after pausing between deploy retries) or Windows system proxies without TUN
      // can cause `fetch failed`. Retry over fresh short-lived node:https connections
      // (both via detected system proxy and fresh direct socket).
      if (!this.usesCustomFetch && url.startsWith("https://")) {
        let payload: { headers: Record<string, string>; body?: string | Buffer } | null = null;
        try {
          payload = await serializeNodeRequestPayload(headers, init);
        } catch (serErr) {
          attemptErrors.push(`payload serialization: ${formatNetworkError(serErr)}`);
        }

        if (payload) {
          const proxyUrl = await detectSystemProxy();
          const transports: Array<{ label: string; proxyUrl: string | null; delayMs: number }> =
            proxyUrl
              ? [
                  { label: "proxy", proxyUrl, delayMs: 350 },
                  { label: "direct-fresh", proxyUrl: null, delayMs: 700 },
                ]
              : [
                  { label: "direct-fresh", proxyUrl: null, delayMs: 350 },
                  { label: "direct-retry", proxyUrl: null, delayMs: 900 },
                ];

          for (const transport of transports) {
            await sleep(transport.delayMs);
            try {
              const retryRes = await httpsRequestDirectOrProxy(url, {
                method,
                headers: payload.headers,
                body: payload.body,
                proxyUrl: transport.proxyUrl,
                timeoutMs: 25_000,
              });
              return parseEnvelope(retryRes.status, retryRes.body);
            } catch (retryErr) {
              attemptErrors.push(`${transport.label}: ${formatNetworkError(retryErr)}`);
            }
          }
        }
      }

      const combined = attemptErrors.join(" | ");
      return {
        ok: false,
        status: 0,
        error: redactSensitive(`Cloudflare API request failed: ${combined}`, secrets),
      };
    }
  }

  private async listAccounts(apiToken: string): Promise<
    { ok: true; accounts: CloudflareAccountSummary[] } | { ok: false; error: string }
  > {
    const res = await this.cfRequest<Array<{ id?: string; name?: string }>>(
      apiToken,
      "GET",
      "/accounts?per_page=50",
    );
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    const accounts: CloudflareAccountSummary[] = [];
    for (const item of Array.isArray(res.result) ? res.result : []) {
      if (typeof item?.id === "string" && item.id.trim()) {
        accounts.push({
          id: item.id.trim(),
          name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : item.id.trim(),
        });
      }
    }
    return { ok: true, accounts };
  }

  private async getWorkersSubdomain(apiToken: string, accountId: string): Promise<string | null> {
    const res = await this.cfRequest<{ subdomain?: string }>(
      apiToken,
      "GET",
      `/accounts/${encodeURIComponent(accountId)}/workers/subdomain`,
    );
    if (!res.ok) return null;
    const sub = res.result?.subdomain?.trim();
    return sub ? sub : null;
  }

  /**
   * Attempts to read or auto-claim a free `*.workers.dev` subdomain for a brand-new Cloudflare account
   * (prevents `[10063] You need a workers.dev subdomain in order to proceed`).
   */
  private async ensureWorkersSubdomain(
    apiToken: string,
    accountId: string,
    onLog?: (level: LogLevel, line: string) => void,
  ): Promise<{ subdomain: string | null; autoRegistered: boolean; error?: string }> {
    const existing = await this.getWorkersSubdomain(apiToken, accountId);
    if (existing) {
      return { subdomain: existing, autoRegistered: false };
    }

    const candidate = deriveCandidateSubdomain(accountId);
    onLog?.("info", `Account ${accountId} has no workers.dev subdomain yet; registering "${candidate}.workers.dev"...`);
    const putRes = await this.cfRequest<{ subdomain?: string }>(
      apiToken,
      "PUT",
      `/accounts/${encodeURIComponent(accountId)}/workers/subdomain`,
      { jsonBody: { subdomain: candidate } },
    );

    if (putRes.ok) {
      const registered = putRes.result?.subdomain?.trim() || candidate;
      onLog?.("info", `Registered workers.dev subdomain: *.${registered}.workers.dev`);
      return { subdomain: registered, autoRegistered: true };
    }

    // Re-check in case Cloudflare created or already had one despite a race/conflict.
    const recheck = await this.getWorkersSubdomain(apiToken, accountId);
    if (recheck) {
      return { subdomain: recheck, autoRegistered: false };
    }

    return { subdomain: null, autoRegistered: false, error: putRes.error };
  }

  private async listActiveZones(
    apiToken: string,
    accountId: string,
  ): Promise<{ ok: true; zones: CloudflareZoneSummary[] } | { ok: false; error: string }> {
    const res = await this.cfRequest<Array<{ id?: string; name?: string; status?: string }>>(
      apiToken,
      "GET",
      `/zones?account.id=${encodeURIComponent(accountId)}&status=active&per_page=50`,
    );
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    const zones: CloudflareZoneSummary[] = [];
    for (const item of Array.isArray(res.result) ? res.result : []) {
      if (typeof item?.id === "string" && typeof item?.name === "string") {
        zones.push({
          id: item.id,
          name: item.name,
          status: typeof item.status === "string" ? item.status : "active",
        });
      }
    }
    return { ok: true, zones };
  }

  private async listWorkerDomains(
    apiToken: string,
    accountId: string,
  ): Promise<Array<{ hostname: string; service: string; zoneName?: string }>> {
    const res = await this.cfRequest<
      Array<{ hostname?: string; service?: string; zone_name?: string }>
    >(apiToken, "GET", `/accounts/${encodeURIComponent(accountId)}/workers/domains`);
    if (!res.ok || !Array.isArray(res.result)) {
      return [];
    }
    const items: Array<{ hostname: string; service: string; zoneName?: string }> = [];
    for (const item of res.result) {
      const hostname = typeof item?.hostname === "string" ? item.hostname.trim().toLowerCase() : "";
      const service = typeof item?.service === "string" ? item.service.trim() : "";
      if (hostname) {
        items.push({
          hostname,
          service,
          zoneName: typeof item?.zone_name === "string" ? item.zone_name.trim().toLowerCase() : undefined,
        });
      }
    }
    return items;
  }

  /**
   * Best-effort read of occupied DNS records (`A`/`AAAA`/`CNAME`) in a zone so the
   * onboarding wizard avoids suggesting hostnames already claimed by legacy cloudflared
   * tunnels or other services. Silently returns an empty set if the token lacks DNS:Read.
   */
  private async listOccupiedDnsHostnames(
    apiToken: string,
    zoneId: string,
  ): Promise<Set<string>> {
    const res = await this.cfRequest<Array<{ name?: string; type?: string }>>(
      apiToken,
      "GET",
      `/zones/${encodeURIComponent(zoneId)}/dns_records?per_page=100`,
    );
    const occupied = new Set<string>();
    if (!res.ok || !Array.isArray(res.result)) {
      return occupied;
    }
    for (const rec of res.result) {
      const type = typeof rec?.type === "string" ? rec.type.toUpperCase() : "";
      const name = typeof rec?.name === "string" ? rec.name.trim().toLowerCase().replace(/\.+$/, "") : "";
      if (name && (type === "A" || type === "AAAA" || type === "CNAME")) {
        occupied.add(name);
      }
    }
    return occupied;
  }

  private async scriptAlreadyExists(
    apiToken: string,
    accountId: string,
    scriptName: string,
  ): Promise<boolean> {
    const res = await this.cfRequest<unknown>(
      apiToken,
      "GET",
      `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/settings`,
    );
    return res.ok;
  }

  private buildUploadFormData(
    workerSource: string,
    workerSecret: string,
    includeMigration: boolean,
  ): FormData {
    const metadata: Record<string, unknown> = {
      main_module: WORKER_MAIN_MODULE,
      compatibility_date: DEFAULT_COMPATIBILITY_DATE,
      bindings: [
        {
          type: "durable_object_namespace",
          name: DO_BINDING_NAME,
          class_name: DO_CLASS_NAME,
        },
        {
          type: "secret_text",
          name: SECRET_BINDING_NAME,
          text: workerSecret,
        },
      ],
    };

    if (includeMigration) {
      metadata.migrations = {
        new_tag: DO_MIGRATION_TAG,
        new_sqlite_classes: [DO_CLASS_NAME],
      };
    }

    const form = new FormData();
    form.set(
      "metadata",
      new Blob([JSON.stringify(metadata)], { type: "application/json" }),
      "metadata.json",
    );
    form.set(
      WORKER_MAIN_MODULE,
      new Blob([workerSource], { type: "application/javascript+module" }),
      WORKER_MAIN_MODULE,
    );
    return form;
  }

  private async resolveWorkerSource(): Promise<string> {
    if (this.workerSourceOverride !== undefined) {
      return this.workerSourceOverride;
    }
    const embedded = getEmbeddedEdgeWorkerSource();
    if (embedded.trim()) {
      return embedded;
    }
    return loadFallbackDiskWorkerSource();
  }

  private async probeWorkerHealth(
    workerUrl: string,
  ): Promise<{ ok: boolean; status: "ok" | "pending"; detail: string }> {
    const healthUrl = `${workerUrl.replace(/\/+$/, "")}/_dmt/health`;

    // Real runtime HTTPS probe: strictly use DoH literal-IP resolution + direct-IP SNI TLS
    // so newly bound domains NEVER query OS / Clash DNS and NEVER poison Fake-IP caches with NXDOMAIN.
    if (!this.usesCustomFetch && healthUrl.startsWith("https://")) {
      const attempts = 3;
      let lastReason = "DNS/TLS still propagating";
      for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
          const { response, resolvedIp, viaProxy } = await httpsGetViaDoH(healthUrl, {
            headers: { accept: "application/json" },
            timeoutMs: this.healthTimeoutMs,
          });
          if (response.status >= 200 && response.status < 300) {
            const data = (() => {
              try {
                return JSON.parse(response.body) as { ok?: boolean; protocol?: number };
              } catch {
                return null;
              }
            })();
            if (data?.ok === true && data.protocol === PROTOCOL_VERSION) {
              const pathDesc = viaProxy
                ? "via system proxy"
                : resolvedIp
                  ? `DoH direct ${resolvedIp}`
                  : "DoH";
              return {
                ok: true,
                status: "ok",
                detail: `Verified /_dmt/health (dmt.v${PROTOCOL_VERSION} ready, ${pathDesc})`,
              };
            }
            lastReason = "Unexpected /_dmt/health payload (DNS may still be switching)";
          } else {
            lastReason = `HTTP ${response.status} (DNS/TLS may still be propagating)`;
          }
        } catch (err) {
          lastReason = err instanceof Error ? err.message : String(err);
        }
        if (attempt < attempts) {
          await sleep(1_200);
        }
      }
      return {
        ok: false,
        status: "pending",
        detail: `DNS/TLS is still propagating (${lastReason}) — usually ready in 10–30s; tunnel connect uses DoH bypass automatically`,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.healthTimeoutMs);
    timer.unref?.();
    try {
      const res = await this.fetchImpl(healthUrl, {
        method: "GET",
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      if (!res.ok) {
        return {
          ok: false,
          status: "pending",
          detail: `Health endpoint returned HTTP ${res.status} (DNS/TLS may still be propagating)`,
        };
      }
      const data = (await res.json().catch(() => null)) as { ok?: boolean; protocol?: number } | null;
      if (data?.ok === true && data.protocol === PROTOCOL_VERSION) {
        return {
          ok: true,
          status: "ok",
          detail: `Verified /_dmt/health (dmt.v${PROTOCOL_VERSION} ready)`,
        };
      }
      return {
        ok: false,
        status: "pending",
        detail: "Unexpected /_dmt/health payload (DNS may still point elsewhere)",
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        status: "pending",
        detail: `Health probe deferred (${msg}) — newly bound domains can take 10–30s for TLS propagation`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Inspects a one-shot Cloudflare API Token to discover available Accounts,
   * the account's `*.workers.dev` subdomain, and active Cloudflare Zones.
   */
  async inspectAccount(
    request: WorkerInspectRequest,
    onLog?: (level: LogLevel, line: string) => void,
  ): Promise<WorkerInspectResult> {
    const apiToken = (request.apiToken ?? "").trim();
    if (!apiToken) {
      return {
        ok: false,
        accounts: [],
        selectedAccountId: null,
        workersSubdomain: null,
        zones: [],
        error: "Please paste a Cloudflare API Token first.",
      };
    }

    onLog?.("info", "Inspecting Cloudflare API Token (accounts, workers.dev subdomain, active zones)...");
    const accountsRes = await this.listAccounts(apiToken);
    if (!accountsRes.ok) {
      return {
        ok: false,
        accounts: [],
        selectedAccountId: null,
        workersSubdomain: null,
        zones: [],
        error: `${accountsRes.error}. Ensure the token grants Account: Account Settings (Read) and Workers Scripts (Edit).`,
      };
    }

    if (accountsRes.accounts.length === 0) {
      return {
        ok: false,
        accounts: [],
        selectedAccountId: null,
        workersSubdomain: null,
        zones: [],
        error: "No Cloudflare accounts accessible with this API Token.",
      };
    }

    const requestedAccountId = (request.accountId ?? "").trim();
    const matched = requestedAccountId
      ? accountsRes.accounts.find((a) => a.id === requestedAccountId)
      : accountsRes.accounts[0];
    const selectedAccountId = matched?.id ?? accountsRes.accounts[0]!.id;

    const [workersSubdomain, zonesRes, workerDomains] = await Promise.all([
      this.getWorkersSubdomain(apiToken, selectedAccountId),
      this.listActiveZones(apiToken, selectedAccountId),
      this.listWorkerDomains(apiToken, selectedAccountId),
    ]);

    const zones = zonesRes.ok ? zonesRes.zones : [];
    const existingScriptDomains = workerDomains
      .filter((d) => d.service === DEFAULT_SCRIPT_NAME)
      .map((d) => d.hostname);
    const otherWorkerDomains = new Set(
      workerDomains.filter((d) => d.service !== DEFAULT_SCRIPT_NAME).map((d) => d.hostname),
    );

    // Best-effort DNS lookup on the first 3 active zones to avoid suggesting a hostname
    // already occupied by a legacy cloudflared CNAME or external A/AAAA record.
    const recommendedHostnames: string[] = [];
    const dnsChecks = await Promise.all(
      zones.slice(0, 3).map(async (zone) => {
        const occupied = await this.listOccupiedDnsHostnames(apiToken, zone.id);
        for (const h of otherWorkerDomains) occupied.add(h);
        return { zone, occupied };
      }),
    );
    for (const { zone, occupied } of dnsChecks) {
      // Remove existingScriptDomains from occupied because Cloudflare Workers Custom Domain
      // records appear as Worker-managed records and are idempotently reusable for this script.
      for (const reusable of existingScriptDomains) {
        occupied.delete(reusable);
      }
      recommendedHostnames.push(
        pickConflictFreeHostname(zone.name, {
          avoidHostnames: occupied,
          existingScriptDomains,
        }),
      );
    }
    for (const zone of zones.slice(3)) {
      recommendedHostnames.push(
        pickConflictFreeHostname(zone.name, {
          avoidHostnames: otherWorkerDomains,
          existingScriptDomains,
        }),
      );
    }

    onLog?.(
      "info",
      `Cloudflare token verified: ${accountsRes.accounts.length} account(s), subdomain=${workersSubdomain ?? "(unset)"}, zones=${zones.length}, existingWorkerDomains=${existingScriptDomains.length}.`,
    );

    return {
      ok: true,
      accounts: accountsRes.accounts,
      selectedAccountId,
      workersSubdomain,
      zones,
      existingWorkerDomains: existingScriptDomains,
      recommendedHostnames,
    };
  }

  /**
   * Deploys the embedded Edge Worker + SQLite Hibernatable Durable Object +
   * `TUNNEL_SECRET` + Custom Domain (or free `*.workers.dev`) in one call.
   */
  async deployEdgeWorker(
    request: WorkerDeployRequest,
    existingWorkerSecret: string,
    onLog?: (level: LogLevel, line: string) => void,
  ): Promise<WorkerDeployExecution> {
    const steps: WorkerDeployStep[] = [];
    const apiToken = (request.apiToken ?? "").trim();
    if (!apiToken) {
      return {
        result: {
          ok: false,
          steps,
          error: "Cloudflare API Token is required for one-click Worker deployment.",
        },
      };
    }

    const scriptCheck = sanitizeScriptName(request.scriptName);
    if (!scriptCheck.ok) {
      return { result: { ok: false, steps, error: scriptCheck.error } };
    }
    const scriptName = scriptCheck.value;

    const rawHostname = (request.hostname ?? "").trim();
    let normalizedHostname = "";
    let forceWorkersDev = false;
    if (rawHostname) {
      const candidate = normalizeHostname(rawHostname);
      if (isWorkersDevHostname(candidate)) {
        // Users re-deploying a previously deployed `*.workers.dev` URL should stay on the free workers.dev route
        // rather than failing Cloudflare active-zone lookup.
        forceWorkersDev = true;
      } else {
        normalizedHostname = candidate;
        if (!isValidHostname(normalizedHostname)) {
          return {
            result: {
              ok: false,
              steps,
              error: `Invalid custom hostname "${rawHostname}". Use a valid FQDN such as magpie.example.com, or leave blank for *.workers.dev.`,
            },
          };
        }
      }
    }

    // Step 1: Resolve Cloudflare Account ID
    let accountId = (request.accountId ?? "").trim();
    if (!accountId) {
      const accountsRes = await this.listAccounts(apiToken);
      if (!accountsRes.ok) {
        steps.push({ id: "auth", ok: false, status: "error", message: accountsRes.error });
        return { result: { ok: false, steps, error: accountsRes.error } };
      }
      if (accountsRes.accounts.length === 0) {
        const msg = "No Cloudflare account found for this API Token.";
        steps.push({ id: "auth", ok: false, status: "error", message: msg });
        return { result: { ok: false, steps, error: msg } };
      }
      if (accountsRes.accounts.length > 1) {
        const summary = accountsRes.accounts.map((a) => `${a.name} (${a.id})`).join(", ");
        const msg = `Multiple Cloudflare accounts detected (${summary}). Click "Inspect Token" and select a target account.`;
        steps.push({ id: "auth", ok: false, status: "error", message: msg });
        return { result: { ok: false, steps, error: msg } };
      }
      accountId = accountsRes.accounts[0]!.id;
    }
    steps.push({
      id: "auth",
      ok: true,
      status: "ok",
      message: `Authenticated Cloudflare account ${accountId}`,
    });
    onLog?.("info", `Deploying zero-binary Edge Worker "${scriptName}" to Cloudflare account ${accountId}...`);

    // Step 2: Upload embedded Edge Worker + SQLite Durable Object + TUNNEL_SECRET
    const workerSource = await this.resolveWorkerSource();
    if (!workerSource.trim()) {
      const msg = "Embedded Edge Worker bundle is missing. Rebuild plugin with `npm run build`.";
      steps.push({ id: "upload", ok: false, status: "error", message: msg });
      return { result: { ok: false, accountId, scriptName, steps, error: msg } };
    }

    const preservedSecret = existingWorkerSecret.trim();
    const shouldRotate = Boolean(request.rotateSecret) || !preservedSecret;
    const workerSecret = shouldRotate ? this.generateSecret() : preservedSecret;

    const exists = await this.scriptAlreadyExists(apiToken, accountId, scriptName);
    const uploadEndpoint = `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}`;

    let includeMigration = !exists;
    let uploadRes = await this.cfRequest<unknown>(apiToken, "PUT", uploadEndpoint, {
      formData: this.buildUploadFormData(workerSource, workerSecret, includeMigration),
      extraSecrets: [workerSecret],
    });

    // Brand-new Cloudflare accounts return [10063] before their workers.dev subdomain is registered.
    // Attempt automatic subdomain registration once and retry upload transparently.
    if (!uploadRes.ok && isWorkersSubdomainMissingError(uploadRes.error)) {
      const subRes = await this.ensureWorkersSubdomain(apiToken, accountId, onLog);
      if (subRes.subdomain) {
        uploadRes = await this.cfRequest<unknown>(apiToken, "PUT", uploadEndpoint, {
          formData: this.buildUploadFormData(workerSource, workerSecret, includeMigration),
          extraSecrets: [workerSecret],
        });
      } else {
        const dashboardUrl = buildWorkersDashboardUrl(accountId);
        const msg =
          `你的 Cloudflare 账号首次使用 Workers，需先免费激活一次 workers.dev 子域（仅需点击页面确认即可）。请打开 ${dashboardUrl} 完成初始化后，再回来点击一键部署。 (${uploadRes.error})`;
        steps.push({ id: "upload", ok: false, status: "error", message: msg });
        return {
          result: {
            ok: false,
            accountId,
            scriptName,
            subdomainSetupUrl: dashboardUrl,
            steps,
            error: msg,
          },
        };
      }
    }

    // Idempotent retry in case script existence check was indeterminate or migration state differed.
    if (!uploadRes.ok && includeMigration && isMigrationAlreadyAppliedError(uploadRes.error)) {
      includeMigration = false;
      onLog?.("info", `Worker "${scriptName}" already has Durable Object migration applied; updating script cleanly...`);
      uploadRes = await this.cfRequest<unknown>(apiToken, "PUT", uploadEndpoint, {
        formData: this.buildUploadFormData(workerSource, workerSecret, false),
        extraSecrets: [workerSecret],
      });
    } else if (!uploadRes.ok && !includeMigration && isMigrationRequiredError(uploadRes.error)) {
      includeMigration = true;
      onLog?.("info", `Applying SQLite Durable Object migration (${DO_CLASS_NAME}) to "${scriptName}"...`);
      uploadRes = await this.cfRequest<unknown>(apiToken, "PUT", uploadEndpoint, {
        formData: this.buildUploadFormData(workerSource, workerSecret, true),
        extraSecrets: [workerSecret],
      });
    }

    if (!uploadRes.ok) {
      steps.push({ id: "upload", ok: false, status: "error", message: uploadRes.error });
      return {
        result: {
          ok: false,
          accountId,
          scriptName,
          steps,
          error: uploadRes.error,
        },
      };
    }

    const kb = (Buffer.byteLength(workerSource, "utf8") / 1024).toFixed(1);
    const uploadMsg = `Uploaded Worker "${scriptName}" (${kb} KB) with SQLite Durable Object (${DO_CLASS_NAME}) and ${shouldRotate ? "new" : "existing"} TUNNEL_SECRET.`;
    steps.push({ id: "upload", ok: true, status: "ok", message: uploadMsg });
    onLog?.("info", uploadMsg);

    // Step 3: Bind Custom Domain OR enable free *.workers.dev subdomain
    let workerUrl = "";
    let finalHostname = "";
    let routeKind: "custom-domain" | "workers-dev";

    if (normalizedHostname && !forceWorkersDev) {
      routeKind = "custom-domain";
      const zonesRes = await this.listActiveZones(apiToken, accountId);
      if (!zonesRes.ok) {
        const msg = `Failed to list Cloudflare zones for custom domain "${normalizedHostname}": ${zonesRes.error}`;
        steps.push({ id: "route", ok: false, status: "error", message: msg });
        return {
          result: { ok: false, accountId, scriptName, routeKind, steps, error: msg },
        };
      }

      const zone = findMatchingZone(normalizedHostname, zonesRes.zones);
      if (!zone) {
        const available = zonesRes.zones.map((z) => z.name).join(", ") || "(none)";
        const msg = `No active Cloudflare zone in account ${accountId} matches "${normalizedHostname}" (available zones: ${available}).`;
        steps.push({ id: "route", ok: false, status: "error", message: msg });
        return {
          result: { ok: false, accountId, scriptName, routeKind, steps, error: msg },
        };
      }

      const domainRes = await this.cfRequest<{ hostname?: string }>(
        apiToken,
        "PUT",
        `/accounts/${encodeURIComponent(accountId)}/workers/domains`,
        {
          jsonBody: {
            hostname: normalizedHostname,
            service: scriptName,
            environment: "production",
            zone_id: zone.id,
          },
          extraSecrets: [workerSecret],
        },
      );

      if (!domainRes.ok) {
        if (isDnsRecordConflictError(domainRes.status, domainRes.error)) {
          const [existingDomains, occupiedDns] = await Promise.all([
            this.listWorkerDomains(apiToken, accountId),
            this.listOccupiedDnsHostnames(apiToken, zone.id),
          ]);
          const reusableForThisScript = existingDomains
            .filter((d) => d.service === scriptName)
            .map((d) => d.hostname);
          const avoid = new Set<string>(occupiedDns);
          for (const d of existingDomains) {
            if (d.service !== scriptName) avoid.add(d.hostname);
          }
          for (const r of reusableForThisScript) {
            avoid.delete(r);
          }
          avoid.add(normalizedHostname.toLowerCase());

          const suggestedHostname = pickConflictFreeHostname(zone.name, {
            avoidHostnames: avoid,
            existingScriptDomains: reusableForThisScript,
          });
          const dnsManageUrl = buildZoneDnsDashboardUrl(accountId, zone.name);
          const msg = `域名 "${normalizedHostname}" 已有旧的 DNS 记录（如旧版 cloudflared 隧道 CNAME），Cloudflare 拒绝覆盖。建议一键改用 "${suggestedHostname}"，或在 Cloudflare DNS 删除旧记录后重试。 (${domainRes.error})`;
          steps.push({ id: "route", ok: false, status: "error", message: msg });
          return {
            result: {
              ok: false,
              accountId,
              scriptName,
              routeKind,
              dnsConflict: {
                hostname: normalizedHostname,
                zoneName: zone.name,
                suggestedHostname,
                dnsManageUrl,
              },
              steps,
              error: msg,
            },
          };
        }

        const msg = `Failed to bind custom domain "${normalizedHostname}" on zone "${zone.name}": ${domainRes.error}`;
        steps.push({ id: "route", ok: false, status: "error", message: msg });
        return {
          result: { ok: false, accountId, scriptName, routeKind, steps, error: msg },
        };
      }

      finalHostname = normalizedHostname;
      workerUrl = `https://${finalHostname}`;
      const routeMsg = `Bound custom domain ${workerUrl} (zone: ${zone.name}, automatic DNS + TLS).`;
      steps.push({ id: "route", ok: true, status: "ok", message: routeMsg });
      onLog?.("info", routeMsg);
    } else {
      routeKind = "workers-dev";
      const subRes = await this.ensureWorkersSubdomain(apiToken, accountId, onLog);
      if (!subRes.subdomain) {
        const dashboardUrl = buildWorkersDashboardUrl(accountId);
        const msg =
          `Your Cloudflare account does not have a *.workers.dev subdomain registered yet. Open ${dashboardUrl} once to claim a free subdomain, or enter a custom domain above.`;
        steps.push({ id: "route", ok: false, status: "error", message: msg });
        return {
          result: {
            ok: false,
            accountId,
            scriptName,
            routeKind,
            subdomainSetupUrl: dashboardUrl,
            steps,
            error: msg,
          },
        };
      }

      const enableRes = await this.cfRequest<{ enabled?: boolean }>(
        apiToken,
        "POST",
        `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/subdomain`,
        {
          jsonBody: { enabled: true },
          extraSecrets: [workerSecret],
        },
      );

      if (!enableRes.ok) {
        const msg = `Failed to enable *.workers.dev route for "${scriptName}": ${enableRes.error}`;
        steps.push({ id: "route", ok: false, status: "error", message: msg });
        return {
          result: { ok: false, accountId, scriptName, routeKind, steps, error: msg },
        };
      }

      finalHostname = `${scriptName}.${subRes.subdomain}.workers.dev`;
      workerUrl = `https://${finalHostname}`;
      const routeMsg = `Enabled free workers.dev endpoint: ${workerUrl}`;
      steps.push({ id: "route", ok: true, status: "ok", message: routeMsg });
      onLog?.("info", routeMsg);
    }

    // Step 4: Best-effort live /_dmt/health verification (via DoH direct IP in real runtime; never poisons Clash DNS)
    const health = await this.probeWorkerHealth(workerUrl);
    steps.push({ id: "health", ok: health.ok, status: health.status, message: health.detail });
    onLog?.(health.ok ? "info" : "warn", health.detail);

    return {
      result: {
        ok: true,
        accountId,
        scriptName,
        workerUrl,
        hostname: finalHostname,
        routeKind,
        secretRotated: shouldRotate,
        healthVerified: health.ok,
        steps,
      },
      workerSecret,
    };
  }
}
