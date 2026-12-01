import type http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { connectViaHttpProxy, detectSystemProxy } from "./proxy-env.js";

export interface DohEndpoint {
  /** Literal IP address so querying DoH NEVER touches OS/Clash DNS. */
  ip: string;
  hostHeader: string;
  pathPrefix: string;
}

/**
 * Built-in DoH servers reached by literal IP (zero OS DNS lookup):
 * - AliDNS (`223.5.5.5`): fast & reliable inside mainland China without VPN.
 * - Cloudflare (`1.1.1.1` / `1.0.0.1`): global authoritative edge for newly created zones.
 */
export const DEFAULT_DOH_ENDPOINTS: readonly DohEndpoint[] = [
  { ip: "1.1.1.1", hostHeader: "cloudflare-dns.com", pathPrefix: "/dns-query" },
  { ip: "223.5.5.5", hostHeader: "dns.alidns.com", pathPrefix: "/resolve" },
  { ip: "1.0.0.1", hostHeader: "cloudflare-dns.com", pathPrefix: "/dns-query" },
];

export interface DohResolveOptions {
  endpoints?: readonly DohEndpoint[];
  timeoutMs?: number;
  proxyUrl?: string | null;
}

export interface DirectHttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

export interface DirectHttpsRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  /** Optional explicit IP to connect to (bypasses OS/Clash DNS completely). */
  directIp?: string;
  /** Optional HTTP CONNECT proxy URL. */
  proxyUrl?: string | null;
}

export function isWorkersDevHostname(hostname: string): boolean {
  const cleaned = hostname
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]!
    .split(":")[0]!
    .replace(/\.$/, "");
  return cleaned === "workers.dev" || cleaned.endsWith(".workers.dev");
}

function isValidPublicIp(ip: string): boolean {
  if (net.isIP(ip) === 0) return false;
  // Filter out Fake-IP (198.18.0.0/15) or unspecified addresses if an intermediary somehow returns one.
  if (ip === "0.0.0.0" || ip === "::" || ip.startsWith("198.18.") || ip.startsWith("198.19.")) {
    return false;
  }
  return true;
}

/**
 * Performs an HTTPS request directly to `directIp` (with proper TLS SNI = `url.hostname`)
 * OR via an HTTP CONNECT `proxyUrl`, without ever querying OS DNS for the target host.
 */
export async function httpsRequestDirectOrProxy(
  rawUrl: string,
  options: DirectHttpsRequestOptions = {},
): Promise<DirectHttpResponse> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:") {
    throw new Error(`httpsRequestDirectOrProxy only supports https:// URLs (got ${parsed.protocol})`);
  }

  const targetHost = parsed.hostname;
  const targetPort = Number(parsed.port || 443);
  const timeoutMs = options.timeoutMs ?? 6_000;
  const method = (options.method ?? "GET").toUpperCase();

  let proxyRawSocket: net.Socket | undefined;
  if (options.proxyUrl) {
    const connectTarget = options.directIp || targetHost;
    proxyRawSocket = await connectViaHttpProxy(
      options.proxyUrl,
      connectTarget,
      targetPort,
      timeoutMs,
    );
  }

  return new Promise<DirectHttpResponse>((resolve, reject) => {
    let settled = false;
    let prebuiltSocket: tls.TLSSocket | undefined;
    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      prebuiltSocket?.destroy();
      proxyRawSocket?.destroy();
      reject(err);
    };

    const timer = setTimeout(() => {
      req.destroy(new Error(`HTTPS request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();

    if (proxyRawSocket) {
      prebuiltSocket = tls.connect({
        socket: proxyRawSocket,
        servername: targetHost,
        rejectUnauthorized: true,
      });
      prebuiltSocket.once("error", finishErr);
    }

    const headers: Record<string, string> = {
      Host: parsed.host,
      ...(options.headers ?? {}),
    };

    const reqOptions: https.RequestOptions = {
      protocol: "https:",
      hostname: options.directIp ?? targetHost,
      port: targetPort,
      path: `${parsed.pathname}${parsed.search}`,
      method,
      headers,
      servername: targetHost,
      agent: false,
    };

    if (prebuiltSocket) {
      reqOptions.createConnection = () => prebuiltSocket!;
    } else if (options.directIp) {
      const ip = options.directIp;
      const family = net.isIP(ip) === 6 ? 6 : 4;
      reqOptions.lookup = (_host, lookupOpts, cb) => {
        if (lookupOpts && typeof lookupOpts === "object" && "all" in lookupOpts && lookupOpts.all) {
          cb(null, [{ address: ip, family }]);
        } else {
          cb(null, ip, family);
        }
      };
    }

    const req = https.request(reqOptions, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer | string) => {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      });
      res.on("end", () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
      res.on("error", (err) => finishErr(err));
    });

    req.on("error", (err) => finishErr(err));

    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

async function querySingleDoh(
  hostname: string,
  endpoint: DohEndpoint,
  timeoutMs: number,
  proxyUrl: string | null,
): Promise<string[]> {
  const url = `https://${endpoint.hostHeader}${endpoint.pathPrefix}?name=${encodeURIComponent(hostname)}&type=A`;
  const res = await httpsRequestDirectOrProxy(url, {
    method: "GET",
    headers: { accept: "application/dns-json" },
    directIp: proxyUrl ? undefined : endpoint.ip,
    proxyUrl,
    timeoutMs,
  });

  if (res.status < 200 || res.status >= 300) {
    return [];
  }

  let json: { Status?: number; Answer?: Array<{ type?: number; data?: string }> };
  try {
    json = JSON.parse(res.body) as {
      Status?: number;
      Answer?: Array<{ type?: number; data?: string }>;
    };
  } catch {
    return [];
  }

  if (json.Status !== 0 || !Array.isArray(json.Answer)) {
    return [];
  }

  const ips: string[] = [];
  for (const ans of json.Answer) {
    if ((ans.type === 1 || ans.type === 28) && typeof ans.data === "string") {
      const candidate = ans.data.trim();
      if (isValidPublicIp(candidate) && !ips.includes(candidate)) {
        ips.push(candidate);
      }
    }
  }
  return ips;
}

/**
 * Resolves A records for `hostname` strictly via DNS-over-HTTPS (connecting by literal DoH IP
 * or system proxy) so newly created custom domains NEVER poison OS / Clash Fake-IP DNS caches.
 */
export async function resolveHostViaDoH(
  hostname: string,
  options: DohResolveOptions = {},
): Promise<string[]> {
  const cleaned = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!cleaned) return [];
  if (net.isIP(cleaned) !== 0) return [cleaned];

  const endpoints = options.endpoints ?? DEFAULT_DOH_ENDPOINTS;
  const timeoutMs = options.timeoutMs ?? 3_500;

  // Try direct literal-IP DoH endpoints first (fast, zero proxy overhead).
  for (const endpoint of endpoints) {
    try {
      const ips = await querySingleDoh(cleaned, endpoint, timeoutMs, null);
      if (ips.length > 0) return ips;
    } catch {
      // Try next endpoint.
    }
  }

  // Fallback: query DoH through detected system HTTP proxy (e.g. Clash system proxy without TUN).
  const proxyUrl =
    options.proxyUrl !== undefined ? options.proxyUrl : await detectSystemProxy();
  if (proxyUrl) {
    for (const endpoint of endpoints) {
      try {
        const ips = await querySingleDoh(cleaned, endpoint, timeoutMs, proxyUrl);
        if (ips.length > 0) return ips;
      } catch {
        // Try next endpoint.
      }
    }
  }

  return [];
}

/**
 * Convenience helper to perform a GET request to an `https://` URL using DoH direct-IP resolution
 * (with system proxy fallback) so OS / Clash DNS is never queried.
 */
export async function httpsGetViaDoH(
  rawUrl: string,
  options: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    proxyUrl?: string | null;
    dohOptions?: DohResolveOptions;
  } = {},
): Promise<{ response: DirectHttpResponse; resolvedIp: string | null; viaProxy: boolean }> {
  const parsed = new URL(rawUrl);
  const timeoutMs = options.timeoutMs ?? 5_000;
  const proxyUrl =
    options.proxyUrl !== undefined ? options.proxyUrl : await detectSystemProxy();

  const ips = await resolveHostViaDoH(parsed.hostname, {
    ...options.dohOptions,
    proxyUrl,
  });

  let lastErr: unknown = null;

  for (const ip of ips.slice(0, 2)) {
    try {
      const response = await httpsRequestDirectOrProxy(rawUrl, {
        method: "GET",
        headers: options.headers,
        directIp: ip,
        timeoutMs,
      });
      return { response, resolvedIp: ip, viaProxy: false };
    } catch (err) {
      lastErr = err;
    }
  }

  if (proxyUrl) {
    try {
      const response = await httpsRequestDirectOrProxy(rawUrl, {
        method: "GET",
        headers: options.headers,
        directIp: ips[0],
        proxyUrl,
        timeoutMs,
      });
      return { response, resolvedIp: ips[0] ?? null, viaProxy: true };
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(`DNS record for ${parsed.hostname} is not yet visible via DoH`);
}
