import { execFile } from "node:child_process";
import net from "node:net";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const PROXY_ENV_KEYS = [
  "HTTPS_PROXY",
  "https_proxy",
  "HTTP_PROXY",
  "http_proxy",
  "ALL_PROXY",
  "all_proxy",
] as const;

let cachedWindowsProxy: { value: string | null; checkedAt: number } | null = null;
const WIN_PROXY_CACHE_TTL_MS = 30_000;

/**
 * Normalizes a raw proxy string (e.g. `127.0.0.1:7897`, `http=127.0.0.1:7897;https=127.0.0.1:7897`,
 * or `http://127.0.0.1:7897`) into an `http://host:port` URL when it is an HTTP(S) proxy.
 */
export function normalizeHttpProxyUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;

  // Handle Windows multi-protocol ProxyServer strings like `http=127.0.0.1:7897;https=127.0.0.1:7897`
  let candidate = trimmed;
  if (trimmed.includes("=") && !trimmed.includes("://")) {
    const entries = trimmed
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean);
    const map = new Map<string, string>();
    for (const entry of entries) {
      const idx = entry.indexOf("=");
      if (idx > 0) {
        map.set(entry.slice(0, idx).trim().toLowerCase(), entry.slice(idx + 1).trim());
      }
    }
    candidate = map.get("https") ?? map.get("http") ?? "";
    if (!candidate) return null;
  }

  // Only HTTP/HTTPS proxies support HTTP CONNECT tunneling in our zero-dep helper.
  if (/^socks/i.test(candidate)) return null;

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)
    ? candidate
    : `http://${candidate}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    const auth =
      parsed.username || parsed.password
        ? `${parsed.username}:${parsed.password}@`
        : "";
    return `${parsed.protocol}//${auth}${parsed.hostname}:${port}`;
  } catch {
    return null;
  }
}

/**
 * Parses `reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings"` output.
 */
export function parseWindowsInternetSettings(output: string): string | null {
  const enableMatch = output.match(/ProxyEnable\s+REG_DWORD\s+0x([0-9a-f]+)/i);
  if (!enableMatch || Number.parseInt(enableMatch[1] ?? "0", 16) !== 1) {
    return null;
  }
  const serverMatch = output.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
  if (!serverMatch?.[1]) {
    return null;
  }
  return normalizeHttpProxyUrl(serverMatch[1]);
}

async function detectWindowsRegistryProxy(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  const now = Date.now();
  if (cachedWindowsProxy && now - cachedWindowsProxy.checkedAt < WIN_PROXY_CACHE_TTL_MS) {
    return cachedWindowsProxy.value;
  }
  try {
    const { stdout } = await execFileAsync(
      "reg",
      [
        "query",
        "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings",
      ],
      { timeout: 2_000, windowsHide: true },
    );
    const parsed = parseWindowsInternetSettings(stdout);
    cachedWindowsProxy = { value: parsed, checkedAt: now };
    return parsed;
  } catch {
    cachedWindowsProxy = { value: null, checkedAt: now };
    return null;
  }
}

export function resetSystemProxyCache(): void {
  cachedWindowsProxy = null;
}

/**
 * Auto-detects an active HTTP(S) proxy from process environment variables or
 * (on Windows) the current user's Internet Settings registry key.
 */
export async function detectSystemProxy(
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | null> {
  for (const key of PROXY_ENV_KEYS) {
    const normalized = normalizeHttpProxyUrl(env[key]);
    if (normalized) return normalized;
  }
  return detectWindowsRegistryProxy();
}

/**
 * Opens a raw TCP tunnel through an HTTP CONNECT proxy to `targetHost:targetPort`.
 */
export async function connectViaHttpProxy(
  proxyUrl: string,
  targetHost: string,
  targetPort: number,
  timeoutMs = 8_000,
): Promise<net.Socket> {
  const parsed = new URL(proxyUrl);
  const proxyHost = parsed.hostname;
  const proxyPort = Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80));

  return new Promise<net.Socket>((resolve, reject) => {
    let settled = false;
    const socket = net.connect({ host: proxyHost, port: proxyPort });
    let headerBuf = "";

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeListener("data", onData);
      socket.removeListener("error", onError);
      socket.removeListener("close", onClose);
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.destroy();
      reject(err);
    };

    const timer = setTimeout(() => {
      fail(new Error(`HTTP proxy CONNECT to ${targetHost}:${targetPort} timed out`));
    }, timeoutMs);
    timer.unref?.();

    const onError = (err: Error) => fail(err);
    const onClose = () => fail(new Error("HTTP proxy closed socket before CONNECT completed"));

    const onData = (chunk: Buffer) => {
      headerBuf += chunk.toString("latin1");
      const sepIdx = headerBuf.indexOf("\r\n\r\n");
      if (sepIdx === -1) {
        if (headerBuf.length > 16_384) {
          fail(new Error("HTTP proxy CONNECT response headers too large"));
        }
        return;
      }
      const statusLine = headerBuf.slice(0, headerBuf.indexOf("\r\n"));
      const match = statusLine.match(/^HTTP\/\d\.\d\s+(\d{3})/);
      const status = match ? Number(match[1]) : 0;
      if (status < 200 || status >= 300) {
        fail(new Error(`HTTP proxy CONNECT rejected (${statusLine || "invalid response"})`));
        return;
      }

      const leftoverStart = sepIdx + 4;
      const leftover = headerBuf.slice(leftoverStart);
      settled = true;
      cleanup();
      if (leftover.length > 0) {
        socket.unshift(Buffer.from(leftover, "latin1"));
      }
      resolve(socket);
    };

    socket.on("error", onError);
    socket.on("close", onClose);
    socket.on("data", onData);

    socket.once("connect", () => {
      const authority = targetHost.includes(":")
        ? `[${targetHost}]:${targetPort}`
        : `${targetHost}:${targetPort}`;
      const lines = [
        `CONNECT ${authority} HTTP/1.1`,
        `Host: ${authority}`,
        "Proxy-Connection: keep-alive",
      ];
      if (parsed.username || parsed.password) {
        const creds = Buffer.from(
          `${decodeURIComponent(parsed.username)}:${decodeURIComponent(parsed.password)}`,
          "utf8",
        ).toString("base64");
        lines.push(`Proxy-Authorization: Basic ${creds}`);
      }
      lines.push("", "");
      socket.write(lines.join("\r\n"));
    });
  });
}
