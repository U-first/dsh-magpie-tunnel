import http from "node:http";
import https from "node:https";
import {
  AUTH_SUBPROTOCOL_PREFIX,
  DEFAULT_INITIAL_WINDOW_BYTES,
  decodeFrame,
  encodeFrame,
  filterForwardedHeaders,
  FrameType,
  HEARTBEAT_PING,
  HEARTBEAT_PONG,
  MAX_DATA_CHUNK_BYTES,
  PROTOCOL_SUBPROTOCOL,
  ReceiveWindow,
  SendWindow,
  type HeaderEntry,
  type OpenPayload,
} from "../../../protocol/index.js";
import { PLUGIN_VERSION } from "../../../shared/defaults.js";
import { redactSensitive } from "../../../shared/redact.js";
import type { BinaryInfo, TunnelConfig } from "../../../shared/types.js";
import { buildPublicUrl } from "../../../shared/validation.js";
import { DirectNodeWebSocket, WebSocketUpgradeError } from "../../net/direct-ws.js";
import { resolveHostViaDoH } from "../../net/doh-resolver.js";
import { detectSystemProxy } from "../../net/proxy-env.js";
import type {
  EngineHealthResult,
  EngineRunningHandle,
  EngineStartContext,
  TunnelEngine,
} from "../types.js";

/** Minimal WHATWG-compatible WebSocket interface (matches Node 22 global WebSocket). */
export interface ClientWebSocketLike {
  readonly readyState: number;
  binaryType: string;
  send(data: string | Uint8Array | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open", listener: () => void): void;
  addEventListener(type: "message", listener: (ev: { data: unknown }) => void): void;
  addEventListener(type: "close", listener: (ev: { code?: number; reason?: string }) => void): void;
  addEventListener(type: "error", listener: (ev: unknown) => void): void;
}

export type ClientWebSocketFactory = (url: string, protocols: string[]) => ClientWebSocketLike;

export interface WorkerWsEngineOptions {
  /** Custom WebSocket factory for deterministic testing (defaults to Node 22 global WebSocket). */
  webSocketFactory?: ClientWebSocketFactory;
  /** Interval between control heartbeats in ms (default: 15_000). */
  heartbeatIntervalMs?: number;
  /** Max time waiting for a heartbeat response before considering the socket dead (default: 10_000). */
  heartbeatTimeoutMs?: number;
  /** Initial per-stream flow-control window in bytes. */
  initialWindowBytes?: number;
  /** Max consecutive auto-reconnect attempts after an unexpected drop (default: 6). */
  maxReconnectAttempts?: number;
}

interface ActiveLocalStream {
  streamId: number;
  req: http.ClientRequest;
  abortController: AbortController;
  sendWindow: SendWindow;
  recvWindow: ReceiveWindow;
  closed: boolean;
}

interface WorkerWsSession {
  ws: ClientWebSocketLike | null;
  streams: Map<number, ActiveLocalStream>;
  heartbeatTimer: NodeJS.Timeout | null;
  reconnectTimer: NodeJS.Timeout | null;
  pendingPongs: Array<(rttMs: number) => void>;
  lastPingSentAt: number | null;
  lastActivityAt: number;
  reconnectAttempts: number;
  stopped: boolean;
  sendPingForHealth: (timeoutMs: number) => Promise<EngineHealthResult>;
  dispose: () => Promise<void>;
}

const WS_OPEN = 1;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 15_000;
const DEFAULT_HEARTBEAT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RECONNECT_ATTEMPTS = 6;

/**
 * Resolves the `wss://` (or `ws://` for local tests) `/_dmt/connect` URL from config.
 */
export function resolveWorkerConnectUrl(config: TunnelConfig): string {
  const rawBase = config.workerUrl.trim() || buildPublicUrl(config.hostname) || "";
  if (!rawBase) {
    throw new Error("worker-ws requires either workerUrl or a valid hostname");
  }
  const parsed = new URL(rawBase);
  if (parsed.protocol === "https:") {
    parsed.protocol = "wss:";
  } else if (parsed.protocol === "http:") {
    parsed.protocol = "ws:";
  } else if (parsed.protocol !== "wss:" && parsed.protocol !== "ws:") {
    throw new Error(`Unsupported workerUrl protocol: ${parsed.protocol}`);
  }
  const trimmedPath = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = trimmedPath.endsWith("/_dmt/connect")
    ? trimmedPath
    : `${trimmedPath}/_dmt/connect`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

function defaultWebSocketFactory(url: string, protocols: string[]): ClientWebSocketLike {
  const WsCtor = (globalThis as unknown as { WebSocket?: new (u: string, p?: string[]) => ClientWebSocketLike })
    .WebSocket;
  if (typeof WsCtor !== "function") {
    throw new Error("Global WebSocket API is unavailable (requires Node.js >= 22)");
  }
  return new WsCtor(url, protocols);
}

async function normalizeWsBinaryData(data: unknown): Promise<Uint8Array | string | null> {
  if (typeof data === "string") return data;
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (data && typeof (data as Blob).arrayBuffer === "function") {
    return new Uint8Array(await (data as Blob).arrayBuffer());
  }
  return null;
}

function classifyWsConnectError(err: unknown, connectUrl: string): Error {
  if (err instanceof WebSocketUpgradeError) {
    if (err.statusCode === 401 || err.statusCode === 403) {
      return new Error(
        `Worker rejected TUNNEL_SECRET (HTTP ${err.statusCode}). Re-deploy the Edge Worker or verify workerSecret.`,
      );
    }
    if (err.statusCode === 404) {
      return new Error(
        `No Magpie Edge Worker found at ${connectUrl} (HTTP 404). Verify the domain route or re-deploy.`,
      );
    }
    return new Error(`Worker WebSocket handshake returned HTTP ${err.statusCode} ${err.statusText}`.trim());
  }

  const raw = redactSensitive(err instanceof Error ? err.message : String(err));
  if (/CERT|TLS|SSL|ERR_TLS|ECONNRESET|socket hang up/i.test(raw)) {
    return new Error(
      `TLS handshake or proxy connection failed (${raw}). New custom domains can take 10–30s for HTTPS cert propagation; please retry shortly.`,
    );
  }
  if (/ENOTFOUND|EAI_AGAIN|DNS/i.test(raw)) {
    return new Error(
      `Domain DNS is not yet resolved (${raw}). Wait 10–30s for DNS propagation and retry.`,
    );
  }
  return new Error(raw || `Failed to open worker-ws WebSocket (${connectUrl}).`);
}

/**
 * Zero-binary pure Node.js 22 TunnelEngine communicating with the user's
 * Cloudflare Worker + Hibernatable Durable Object via the 6-frame protocol.
 */
export class WorkerWsTunnelEngine implements TunnelEngine {
  readonly id = "worker-ws" as const;
  readonly displayName = "Cloudflare Worker WS (Zero-Binary)";

  private readonly webSocketFactory: ClientWebSocketFactory;
  private readonly usesCustomFactory: boolean;
  private readonly heartbeatIntervalMs: number;
  private readonly heartbeatTimeoutMs: number;
  private readonly initialWindowBytes: number;
  private readonly maxReconnectAttempts: number;

  constructor(options: WorkerWsEngineOptions = {}) {
    this.usesCustomFactory = typeof options.webSocketFactory === "function";
    this.webSocketFactory = options.webSocketFactory ?? defaultWebSocketFactory;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? DEFAULT_HEARTBEAT_TIMEOUT_MS;
    this.initialWindowBytes = options.initialWindowBytes ?? DEFAULT_INITIAL_WINDOW_BYTES;
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? DEFAULT_MAX_RECONNECT_ATTEMPTS;
  }

  async inspectBinary(_config: TunnelConfig): Promise<BinaryInfo> {
    return {
      engine: this.id,
      resolvedPath: "builtin://worker-ws",
      source: "builtin",
      version: PLUGIN_VERSION,
      managedPath: "builtin://worker-ws",
      platformAsset: null,
    };
  }

  async start(ctx: EngineStartContext): Promise<EngineRunningHandle> {
    const { config, onLog, onUnexpectedExit } = ctx;
    const secret = config.workerSecret.trim();
    if (!secret) {
      throw new Error("workerSecret is required for the zero-binary worker-ws engine");
    }

    const connectUrl = resolveWorkerConnectUrl(config);
    const originParsed = new URL(config.originUrl);
    const subprotocols = [PROTOCOL_SUBPROTOCOL, `${AUTH_SUBPROTOCOL_PREFIX}${secret}`];

    onLog("info", `Connecting zero-binary worker-ws engine to ${connectUrl} -> ${config.originUrl}`);

    const session: WorkerWsSession = {
      ws: null,
      streams: new Map<number, ActiveLocalStream>(),
      heartbeatTimer: null,
      reconnectTimer: null,
      pendingPongs: [],
      lastPingSentAt: null,
      lastActivityAt: Date.now(),
      reconnectAttempts: 0,
      stopped: false,
      sendPingForHealth: async (timeoutMs: number): Promise<EngineHealthResult> => {
        const startMs = Date.now();
        const ws = session.ws;
        if (!ws || ws.readyState !== WS_OPEN) {
          return { ok: false, latencyMs: 0, detail: "Control WebSocket is not open" };
        }
        return new Promise<EngineHealthResult>((resolve) => {
          let settled = false;
          const finish = (res: EngineHealthResult) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(res);
          };
          const onPong = () => {
            finish({
              ok: true,
              latencyMs: Math.max(0, Date.now() - startMs),
              detail: `connected, activeStreams=${session.streams.size}`,
            });
          };
          const timer = setTimeout(() => {
            session.pendingPongs = session.pendingPongs.filter((fn) => fn !== onPong);
            finish({ ok: false, latencyMs: Date.now() - startMs, detail: "Heartbeat pong timed out" });
          }, timeoutMs);
          timer.unref?.();

          session.pendingPongs.push(onPong);
          try {
            ws.send(HEARTBEAT_PING);
          } catch (err) {
            session.pendingPongs = session.pendingPongs.filter((fn) => fn !== onPong);
            finish({
              ok: false,
              latencyMs: Date.now() - startMs,
              detail: err instanceof Error ? err.message : String(err),
            });
          }
        });
      },
      dispose: async (): Promise<void> => {
        if (session.stopped) return;
        session.stopped = true;
        if (session.heartbeatTimer) {
          clearInterval(session.heartbeatTimer);
          session.heartbeatTimer = null;
        }
        if (session.reconnectTimer) {
          clearTimeout(session.reconnectTimer);
          session.reconnectTimer = null;
        }
        abortAllStreams("Tunnel stopped");
        const ws = session.ws;
        session.ws = null;
        if (ws) {
          try {
            ws.close(4000, "Stopped by user");
          } catch {
            // Ignore close errors.
          }
        }
      },
    };

    const sendFrame = (bytes: Uint8Array): boolean => {
      const ws = session.ws;
      if (!ws || ws.readyState !== WS_OPEN) return false;
      try {
        ws.send(bytes);
        return true;
      } catch {
        return false;
      }
    };

    const sendReset = (streamId: number, reason: string) => {
      sendFrame(encodeFrame({ type: FrameType.RESET, streamId, reason }));
    };

    const cleanupStream = (stream: ActiveLocalStream) => {
      if (stream.closed) return;
      stream.closed = true;
      stream.sendWindow.close("Local stream closed");
      stream.abortController.abort();
      session.streams.delete(stream.streamId);
    };

    const abortAllStreams = (reason: string) => {
      for (const stream of Array.from(session.streams.values())) {
        cleanupStream(stream);
        try {
          stream.req.destroy(new Error(reason));
        } catch {
          // Ignore destroy errors.
        }
      }
    };

    const handleOpenStream = (streamId: number, payload: OpenPayload) => {
      const targetUrl = new URL(payload.path, originParsed);
      const isHttps = targetUrl.protocol === "https:";
      const requestFn = isHttps ? https.request : http.request;

      const outHeaders: Record<string, string | string[]> = {};
      for (const [k, v] of filterForwardedHeaders(payload.headers)) {
        const existing = outHeaders[k];
        if (existing === undefined) {
          outHeaders[k] = v;
        } else if (Array.isArray(existing)) {
          existing.push(v);
        } else {
          outHeaders[k] = [existing, v];
        }
      }
      outHeaders["host"] = originParsed.host;

      const abortController = new AbortController();
      const sendWindow = new SendWindow(this.initialWindowBytes);
      const recvWindow = new ReceiveWindow({ initialWindowBytes: this.initialWindowBytes });

      const req = requestFn(
        {
          protocol: targetUrl.protocol,
          hostname: targetUrl.hostname,
          port: targetUrl.port ? Number(targetUrl.port) : isHttps ? 443 : 80,
          method: payload.method,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          headers: outHeaders,
          rejectUnauthorized: isHttps ? !config.noTlsVerify : undefined,
        },
        (res) => {
          if (stream.closed) {
            res.resume();
            return;
          }

          const status = res.statusCode ?? 502;
          const respHeaders: HeaderEntry[] = [];
          const raw = res.rawHeaders;
          for (let i = 0; i < raw.length - 1; i += 2) {
            const name = raw[i];
            const value = raw[i + 1];
            if (name && value !== undefined) {
              respHeaders.push([name, value]);
            }
          }
          const hasBody =
            payload.method !== "HEAD" &&
            status !== 101 &&
            status !== 204 &&
            status !== 205 &&
            status !== 304;

          const sentHead = sendFrame(
            encodeFrame({
              type: FrameType.HEAD,
              streamId,
              payload: {
                status,
                headers: filterForwardedHeaders(respHeaders),
                hasBody,
              },
            }),
          );
          if (!sentHead) {
            cleanupStream(stream);
            res.destroy();
            return;
          }
          if (!hasBody) {
            cleanupStream(stream);
            res.resume();
            return;
          }

          void (async () => {
            try {
              for await (const rawChunk of res) {
                if (stream.closed) break;
                const buf =
                  rawChunk instanceof Uint8Array ? rawChunk : Buffer.from(rawChunk as string);
                let offset = 0;
                while (offset < buf.byteLength && !stream.closed) {
                  const limit = Math.min(buf.byteLength - offset, MAX_DATA_CHUNK_BYTES);
                  const allowed = await stream.sendWindow.acquire(
                    limit,
                    stream.abortController.signal,
                  );
                  if (stream.closed) break;
                  const slice = buf.subarray(offset, offset + allowed);
                  if (!sendFrame(encodeFrame({ type: FrameType.DATA, streamId, payload: slice }))) {
                    cleanupStream(stream);
                    res.destroy();
                    return;
                  }
                  offset += allowed;
                }
              }
              if (!stream.closed) {
                sendFrame(encodeFrame({ type: FrameType.END, streamId }));
                cleanupStream(stream);
              }
            } catch (err) {
              if (!stream.closed) {
                const reason = err instanceof Error ? err.message : String(err);
                sendReset(streamId, redactSensitive(reason));
                cleanupStream(stream);
              }
              res.destroy();
            }
          })();
        },
      );

      const stream: ActiveLocalStream = {
        streamId,
        req,
        abortController,
        sendWindow,
        recvWindow,
        closed: false,
      };
      session.streams.set(streamId, stream);

      req.on("error", (err) => {
        if (!stream.closed) {
          sendReset(streamId, redactSensitive(`origin_error: ${err.message}`));
          cleanupStream(stream);
        }
      });

      if (!payload.hasBody) {
        req.end();
      }
    };

    const handleControlPayload = (normalized: Uint8Array | string) => {
      session.lastActivityAt = Date.now();

      if (typeof normalized === "string") {
        if (normalized === HEARTBEAT_PONG) {
          const rtt = session.lastPingSentAt ? Date.now() - session.lastPingSentAt : 0;
          session.lastPingSentAt = null;
          const waiters = session.pendingPongs;
          session.pendingPongs = [];
          for (const fn of waiters) {
            fn(rtt);
          }
        }
        return;
      }

      let frame;
      try {
        frame = decodeFrame(normalized);
      } catch (err) {
        onLog(
          "warn",
          `Received malformed protocol frame from edge: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
      }

      if (frame.type === FrameType.OPEN) {
        handleOpenStream(frame.streamId, frame.payload);
        return;
      }

      const stream = session.streams.get(frame.streamId);
      if (!stream || stream.closed) {
        return;
      }

      switch (frame.type) {
        case FrameType.DATA: {
          if (!stream.recvWindow.onReceive(frame.payload.byteLength)) {
            sendReset(stream.streamId, "window_exceeded");
            cleanupStream(stream);
            stream.req.destroy();
            return;
          }
          const grantIfReady = () => {
            if (stream.closed) return;
            const grant = stream.recvWindow.onConsume(frame.payload.byteLength);
            if (grant > 0) {
              sendFrame(
                encodeFrame({
                  type: FrameType.WINDOW,
                  streamId: stream.streamId,
                  grantBytes: grant,
                }),
              );
            }
          };
          const okToContinue = stream.req.write(frame.payload);
          if (okToContinue) {
            grantIfReady();
          } else {
            stream.req.once("drain", grantIfReady);
          }
          return;
        }
        case FrameType.END: {
          stream.req.end();
          return;
        }
        case FrameType.RESET: {
          cleanupStream(stream);
          try {
            stream.req.destroy();
          } catch {
            // Ignore destroy errors.
          }
          return;
        }
        case FrameType.WINDOW: {
          stream.sendWindow.grant(frame.grantBytes);
          return;
        }
        default:
          return;
      }
    };

    let initialConnected = false;
    let activeFallbackFactory: ClientWebSocketFactory | null = null;

    const openSocket = (
      isInitial: boolean,
      overrideFactory?: ClientWebSocketFactory,
      viaLabel?: string,
    ): Promise<void> => {
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        let lastErrorObj: unknown = null;
        const finishOk = () => {
          if (settled) return;
          settled = true;
          clearTimeout(readyTimer);
          resolve();
        };
        const finishErr = (err: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(readyTimer);
          reject(err);
        };

        const readyTimer = setTimeout(() => {
          try {
            ws.close(4003, "Connect timeout");
          } catch {
            // Ignore close error.
          }
          finishErr(new Error(`Timed out connecting worker-ws to ${connectUrl}`));
        }, config.readyTimeoutMs);
        readyTimer.unref?.();

        let ws: ClientWebSocketLike;
        const factory = overrideFactory ?? activeFallbackFactory ?? this.webSocketFactory;
        try {
          ws = factory(connectUrl, subprotocols);
          ws.binaryType = "arraybuffer";
        } catch (err) {
          finishErr(err instanceof Error ? err : new Error(String(err)));
          return;
        }

        session.ws = ws;

        ws.addEventListener("open", () => {
          session.lastActivityAt = Date.now();
          session.reconnectAttempts = 0;
          initialConnected = true;
          onLog(
            "info",
            `worker-ws control channel established (${connectUrl}${viaLabel ? ` via ${viaLabel}` : ""})`,
          );
          finishOk();
        });

        ws.addEventListener("message", (ev) => {
          void normalizeWsBinaryData(ev.data).then((normalized) => {
            if (normalized !== null) {
              handleControlPayload(normalized);
            }
          });
        });

        ws.addEventListener("error", (ev) => {
          lastErrorObj = ev;
          if (isInitial && !settled) {
            if (ev instanceof Error) {
              finishErr(ev);
              return;
            }
            const nested =
              ev && typeof ev === "object" && "error" in ev && (ev as { error?: unknown }).error instanceof Error
                ? ((ev as { error: Error }).error)
                : null;
            finishErr(
              nested ??
                new Error(
                  `Failed to open worker-ws WebSocket (${connectUrl}). Verify workerUrl and workerSecret.`,
                ),
            );
          }
        });

        ws.addEventListener("close", (ev) => {
          const code = ev.code ?? 1006;
          const reason = redactSensitive(ev.reason || `code=${code}`);
          if (session.ws === ws) {
            session.ws = null;
          }
          abortAllStreams(`Control WebSocket closed (${reason})`);

          if (isInitial && !settled) {
            if (lastErrorObj instanceof Error) {
              finishErr(lastErrorObj);
            } else {
              finishErr(new Error(`worker-ws rejected or closed before ready (${reason})`));
            }
            return;
          }
          if (session.stopped || !initialConnected) {
            return;
          }

          // Fatal codes (4001 replaced, 1008 policy/auth) should not spin-loop reconnect.
          if (code === 4001 || code === 1008 || code === 4002) {
            session.stopped = true;
            onUnexpectedExit(code, null, `worker-ws closed (${reason})`);
            return;
          }

          session.reconnectAttempts += 1;
          if (session.reconnectAttempts > this.maxReconnectAttempts) {
            session.stopped = true;
            onUnexpectedExit(
              code,
              null,
              `worker-ws lost connection after ${this.maxReconnectAttempts} reconnect attempts (${reason})`,
            );
            return;
          }

          const delayMs = Math.min(15_000, 1_000 * 2 ** (session.reconnectAttempts - 1));
          onLog(
            "warn",
            `worker-ws disconnected (${reason}); reconnecting in ${delayMs}ms (attempt ${session.reconnectAttempts}/${this.maxReconnectAttempts})...`,
          );
          session.reconnectTimer = setTimeout(() => {
            if (session.stopped) return;
            void openSocket(false).catch((err) => {
              onLog(
                "warn",
                `worker-ws reconnect failed: ${redactSensitive(err instanceof Error ? err.message : String(err))}`,
              );
            });
          }, delayMs);
          session.reconnectTimer.unref?.();
        });
      });
    };

    try {
      await openSocket(true);
    } catch (primaryErr) {
      let connectedViaFallback = false;
      let lastFallbackErr: unknown = null;

      if (!this.usesCustomFactory && connectUrl.startsWith("wss://") && !session.stopped) {
        const parsedConnect = new URL(connectUrl);
        onLog(
          "warn",
          `Primary WebSocket failed (${redactSensitive(primaryErr instanceof Error ? primaryErr.message : String(primaryErr))}); retrying via DoH direct-IP / system proxy...`,
        );

        const proxyUrl = await detectSystemProxy();
        const dohIps = await resolveHostViaDoH(parsedConnect.hostname, { proxyUrl });

        const candidates: Array<{ label: string; factory: ClientWebSocketFactory }> = [];
        for (const ip of dohIps.slice(0, 2)) {
          candidates.push({
            label: `DoH direct ${ip}`,
            factory: (u, p) =>
              new DirectNodeWebSocket(u, p, {
                directIp: ip,
                handshakeTimeoutMs: config.readyTimeoutMs,
              }),
          });
        }
        if (proxyUrl) {
          candidates.push({
            label: "system proxy",
            factory: (u, p) =>
              new DirectNodeWebSocket(u, p, {
                directIp: dohIps[0],
                proxyUrl,
                handshakeTimeoutMs: config.readyTimeoutMs,
              }),
          });
        }

        for (const candidate of candidates) {
          if (session.stopped) break;
          try {
            await openSocket(true, candidate.factory, candidate.label);
            activeFallbackFactory = candidate.factory;
            connectedViaFallback = true;
            break;
          } catch (fbErr) {
            lastFallbackErr = fbErr;
            if (
              fbErr instanceof WebSocketUpgradeError &&
              (fbErr.statusCode === 401 || fbErr.statusCode === 403 || fbErr.statusCode === 404)
            ) {
              break;
            }
          }
        }
      }

      if (!connectedViaFallback) {
        await session.dispose();
        throw lastFallbackErr
          ? classifyWsConnectError(lastFallbackErr, connectUrl)
          : primaryErr;
      }
    }

    session.heartbeatTimer = setInterval(() => {
      if (session.stopped) return;
      const ws = session.ws;
      if (!ws || ws.readyState !== WS_OPEN) return;

      if (
        session.lastPingSentAt !== null &&
        Date.now() - session.lastActivityAt > this.heartbeatTimeoutMs
      ) {
        onLog("warn", "worker-ws heartbeat timed out; cycling control WebSocket...");
        session.lastPingSentAt = null;
        try {
          ws.close(4004, "Heartbeat timeout");
        } catch {
          // Ignore close error.
        }
        return;
      }

      session.lastPingSentAt = Date.now();
      try {
        ws.send(HEARTBEAT_PING);
      } catch {
        // Close listener handles reconnect.
      }
    }, this.heartbeatIntervalMs);
    session.heartbeatTimer.unref?.();

    return {
      engineId: this.id,
      pid: null,
      metricsPort: null,
      stopping: false,
      session,
    };
  }

  async stop(handle: EngineRunningHandle): Promise<void> {
    handle.stopping = true;
    const session = handle.session as WorkerWsSession | undefined;
    if (session) {
      await session.dispose();
    }
  }

  async probeHealth(handle: EngineRunningHandle, timeoutMs = 3_000): Promise<EngineHealthResult> {
    const session = handle.session as WorkerWsSession | undefined;
    if (!session || session.stopped) {
      return { ok: false, latencyMs: 0, detail: "worker-ws session not active" };
    }
    return session.sendPingForHealth(timeoutMs);
  }
}
