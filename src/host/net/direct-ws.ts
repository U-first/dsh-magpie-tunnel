import { createHash, randomBytes } from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import type { ClientWebSocketLike } from "../engines/worker-ws/engine.js";
import { connectViaHttpProxy } from "./proxy-env.js";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const OP_CONT = 0x0;
const OP_TEXT = 0x1;
const OP_BINARY = 0x2;
const OP_CLOSE = 0x8;
const OP_PING = 0x9;
const OP_PONG = 0xa;

export interface DirectWebSocketOptions {
  /** Connect to this literal IP instead of OS DNS (TLS SNI still uses the URL hostname). */
  directIp?: string;
  /** Optional HTTP CONNECT proxy URL (`http://127.0.0.1:7897`). */
  proxyUrl?: string | null;
  /** Handshake timeout in ms (default: 10_000). */
  handshakeTimeoutMs?: number;
}

export class WebSocketUpgradeError extends Error {
  readonly statusCode: number;
  readonly statusText: string;

  constructor(statusCode: number, statusText: string) {
    super(`WebSocket upgrade rejected with HTTP ${statusCode} ${statusText}`.trim());
    this.name = "WebSocketUpgradeError";
    this.statusCode = statusCode;
    this.statusText = statusText;
  }
}

export function encodeClientWsFrame(opcode: number, payload: Buffer, fin = true): Buffer {
  const maskKey = randomBytes(4);
  const len = payload.length;

  let headerLen = 2;
  if (len >= 126 && len <= 0xffff) {
    headerLen += 2;
  } else if (len > 0xffff) {
    headerLen += 8;
  }

  const out = Buffer.allocUnsafe(headerLen + 4 + len);
  out[0] = (fin ? 0x80 : 0x00) | (opcode & 0x0f);

  let offset = 2;
  if (len < 126) {
    out[1] = 0x80 | len;
  } else if (len <= 0xffff) {
    out[1] = 0x80 | 126;
    out.writeUInt16BE(len, 2);
    offset = 4;
  } else {
    out[1] = 0x80 | 127;
    out.writeBigUInt64BE(BigInt(len), 2);
    offset = 10;
  }

  maskKey.copy(out, offset);
  offset += 4;

  for (let i = 0; i < len; i += 1) {
    out[offset + i] = payload[i]! ^ maskKey[i & 3]!;
  }
  return out;
}

interface ParsedWsFrame {
  fin: boolean;
  opcode: number;
  payload: Buffer;
  bytesConsumed: number;
}

export function tryDecodeWsFrame(buf: Buffer): ParsedWsFrame | null {
  if (buf.length < 2) return null;
  const b0 = buf[0]!;
  const b1 = buf[1]!;
  const fin = (b0 & 0x80) !== 0;
  const opcode = b0 & 0x0f;
  const masked = (b1 & 0x80) !== 0;
  let len = b1 & 0x7f;
  let offset = 2;

  if (len === 126) {
    if (buf.length < offset + 2) return null;
    len = buf.readUInt16BE(offset);
    offset += 2;
  } else if (len === 127) {
    if (buf.length < offset + 8) return null;
    const bigLen = buf.readBigUInt64BE(offset);
    if (bigLen > BigInt(64 * 1024 * 1024)) {
      throw new Error("Incoming WebSocket frame exceeds 64 MiB safety cap");
    }
    len = Number(bigLen);
    offset += 8;
  }

  let maskKey: Buffer | null = null;
  if (masked) {
    if (buf.length < offset + 4) return null;
    maskKey = buf.subarray(offset, offset + 4);
    offset += 4;
  }

  if (buf.length < offset + len) return null;
  const rawPayload = buf.subarray(offset, offset + len);
  let payload: Buffer;
  if (maskKey) {
    payload = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i += 1) {
      payload[i] = rawPayload[i]! ^ maskKey[i & 3]!;
    }
  } else {
    payload = Buffer.from(rawPayload);
  }

  return {
    fin,
    opcode,
    payload,
    bytesConsumed: offset + len,
  };
}

/**
 * Pure Node.js RFC 6455 Client WebSocket supporting literal-IP TLS+SNI connections
 * (bypassing poisoned OS / Clash Fake-IP DNS) and HTTP CONNECT system proxies.
 */
export class DirectNodeWebSocket implements ClientWebSocketLike {
  readyState = 0; // 0=CONNECTING, 1=OPEN, 2=CLOSING, 3=CLOSED
  binaryType = "arraybuffer";

  private socket: net.Socket | tls.TLSSocket | null = null;
  private rxBuffer: Buffer = Buffer.alloc(0);
  private fragOpcode: number | null = null;
  private fragChunks: Buffer[] = [];
  private closed = false;
  private handshakeDone = false;
  private handshakeTimer: NodeJS.Timeout | null = null;

  private readonly listeners = {
    open: [] as Array<() => void>,
    message: [] as Array<(ev: { data: unknown }) => void>,
    close: [] as Array<(ev: { code?: number; reason?: string }) => void>,
    error: [] as Array<(ev: unknown) => void>,
  };

  constructor(url: string, protocols: string[], options: DirectWebSocketOptions = {}) {
    void this.connect(url, protocols, options);
  }

  addEventListener(type: "open", listener: () => void): void;
  addEventListener(type: "message", listener: (ev: { data: unknown }) => void): void;
  addEventListener(type: "close", listener: (ev: { code?: number; reason?: string }) => void): void;
  addEventListener(type: "error", listener: (ev: unknown) => void): void;
  addEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (...args: never[]) => void,
  ): void {
    (this.listeners[type] as Array<(...args: never[]) => void>).push(listener);
  }

  private emitOpen(): void {
    for (const fn of [...this.listeners.open]) fn();
  }

  private emitMessage(data: unknown): void {
    for (const fn of [...this.listeners.message]) fn({ data });
  }

  private emitError(err: unknown): void {
    for (const fn of [...this.listeners.error]) fn(err);
  }

  private emitClose(code: number, reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3;
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy();
    }
    for (const fn of [...this.listeners.close]) fn({ code, reason });
  }

  private async connect(
    rawUrl: string,
    protocols: string[],
    options: DirectWebSocketOptions,
  ): Promise<void> {
    const parsed = new URL(rawUrl);
    const isSecure = parsed.protocol === "wss:";
    if (!isSecure && parsed.protocol !== "ws:") {
      this.emitError(new Error(`Unsupported WebSocket protocol: ${parsed.protocol}`));
      this.emitClose(1006, "Unsupported protocol");
      return;
    }

    const hostname = parsed.hostname;
    const port = Number(parsed.port || (isSecure ? 443 : 80));
    const connectHost = options.directIp || hostname;
    const timeoutMs = options.handshakeTimeoutMs ?? 10_000;

    this.handshakeTimer = setTimeout(() => {
      if (!this.handshakeDone && !this.closed) {
        const err = new Error(`Direct WebSocket handshake timed out (${hostname})`);
        this.emitError(err);
        this.emitClose(1006, err.message);
      }
    }, timeoutMs);
    this.handshakeTimer.unref?.();

    try {
      let sock: net.Socket | tls.TLSSocket;
      if (options.proxyUrl) {
        const tunneled = await connectViaHttpProxy(options.proxyUrl, connectHost, port, timeoutMs);
        sock = isSecure
          ? tls.connect({
              socket: tunneled,
              servername: hostname,
              rejectUnauthorized: true,
            })
          : tunneled;
      } else if (isSecure) {
        sock = tls.connect({
          host: connectHost,
          port,
          servername: hostname,
          rejectUnauthorized: true,
        });
      } else {
        sock = net.connect({ host: connectHost, port });
      }

      if (this.closed) {
        sock.destroy();
        return;
      }

      this.socket = sock;
      sock.setNoDelay?.(true);

      const wsKey = randomBytes(16).toString("base64");
      const expectedAccept = createHash("sha1").update(`${wsKey}${WS_GUID}`).digest("base64");

      const sendHandshake = () => {
        const pathWithQuery = `${parsed.pathname || "/"}${parsed.search}`;
        const lines = [
          `GET ${pathWithQuery} HTTP/1.1`,
          `Host: ${parsed.host}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${wsKey}`,
          "Sec-WebSocket-Version: 13",
        ];
        if (protocols.length > 0) {
          lines.push(`Sec-WebSocket-Protocol: ${protocols.join(", ")}`);
        }
        lines.push("", "");
        sock.write(lines.join("\r\n"));
      };

      let headerAcc: Buffer = Buffer.alloc(0);

      sock.on("data", (chunk: Buffer) => {
        if (this.closed) return;
        if (!this.handshakeDone) {
          headerAcc = Buffer.concat([headerAcc, chunk]);
          const sepIdx = headerAcc.indexOf("\r\n\r\n");
          if (sepIdx === -1) {
            if (headerAcc.length > 32_768) {
              const err = new Error("WebSocket upgrade response headers exceeded 32 KiB");
              this.emitError(err);
              this.emitClose(1006, err.message);
            }
            return;
          }

          const headText = headerAcc.subarray(0, sepIdx).toString("latin1");
          const remainder = headerAcc.subarray(sepIdx + 4);
          const headerLines = headText.split("\r\n");
          const statusLine = headerLines[0] ?? "";
          const statusMatch = statusLine.match(/^HTTP\/\d\.\d\s+(\d{3})\s*(.*)$/);
          const statusCode = statusMatch ? Number(statusMatch[1]) : 0;
          const statusText = statusMatch?.[2]?.trim() ?? "";

          if (statusCode !== 101) {
            const err = new WebSocketUpgradeError(statusCode, statusText);
            this.emitError(err);
            this.emitClose(statusCode === 401 || statusCode === 403 ? 1008 : 1006, err.message);
            return;
          }

          const headerMap = new Map<string, string>();
          for (let i = 1; i < headerLines.length; i += 1) {
            const line = headerLines[i]!;
            const colon = line.indexOf(":");
            if (colon > 0) {
              headerMap.set(
                line.slice(0, colon).trim().toLowerCase(),
                line.slice(colon + 1).trim(),
              );
            }
          }

          if (headerMap.get("sec-websocket-accept") !== expectedAccept) {
            const err = new Error("Invalid Sec-WebSocket-Accept header in server upgrade response");
            this.emitError(err);
            this.emitClose(1006, err.message);
            return;
          }

          this.handshakeDone = true;
          if (this.handshakeTimer) {
            clearTimeout(this.handshakeTimer);
            this.handshakeTimer = null;
          }
          this.readyState = 1;
          this.emitOpen();

          if (remainder.length > 0) {
            this.processIncomingBytes(remainder);
          }
          return;
        }

        this.processIncomingBytes(chunk);
      });

      sock.on("error", (err: Error) => {
        if (this.closed) return;
        this.emitError(err);
        this.emitClose(1006, err.message);
      });

      sock.on("close", () => {
        if (!this.closed) {
          this.emitClose(1006, "Socket closed");
        }
      });

      if (isSecure) {
        (sock as tls.TLSSocket).once("secureConnect", sendHandshake);
      } else {
        sock.once("connect", sendHandshake);
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.emitError(error);
      this.emitClose(1006, error.message);
    }
  }

  private processIncomingBytes(chunk: Buffer): void {
    this.rxBuffer = this.rxBuffer.length === 0 ? chunk : Buffer.concat([this.rxBuffer, chunk]);

    while (this.rxBuffer.length > 0 && !this.closed) {
      let frame: ParsedWsFrame | null;
      try {
        frame = tryDecodeWsFrame(this.rxBuffer);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.emitError(err);
        this.emitClose(1009, message);
        return;
      }
      if (!frame) return;

      this.rxBuffer =
        frame.bytesConsumed >= this.rxBuffer.length
          ? Buffer.alloc(0)
          : this.rxBuffer.subarray(frame.bytesConsumed);

      this.handleFrame(frame);
    }
  }

  private handleFrame(frame: ParsedWsFrame): void {
    switch (frame.opcode) {
      case OP_PING: {
        if (this.readyState === 1 && this.socket && !this.socket.destroyed) {
          this.socket.write(encodeClientWsFrame(OP_PONG, frame.payload));
        }
        return;
      }
      case OP_PONG:
        return;
      case OP_CLOSE: {
        let code = 1000;
        let reason = "";
        if (frame.payload.length >= 2) {
          code = frame.payload.readUInt16BE(0);
          reason = frame.payload.subarray(2).toString("utf8");
        }
        if (this.readyState === 1 && this.socket && !this.socket.destroyed) {
          this.readyState = 2;
          try {
            this.socket.write(encodeClientWsFrame(OP_CLOSE, frame.payload));
          } catch {
            // Ignore write errors during close.
          }
        }
        this.emitClose(code, reason);
        return;
      }
      case OP_TEXT:
      case OP_BINARY: {
        if (frame.fin) {
          this.deliverDataFrame(frame.opcode, frame.payload);
        } else {
          this.fragOpcode = frame.opcode;
          this.fragChunks = [frame.payload];
        }
        return;
      }
      case OP_CONT: {
        if (this.fragOpcode === null) return;
        this.fragChunks.push(frame.payload);
        if (frame.fin) {
          const op = this.fragOpcode;
          const combined = Buffer.concat(this.fragChunks);
          this.fragOpcode = null;
          this.fragChunks = [];
          this.deliverDataFrame(op, combined);
        }
        return;
      }
      default:
        return;
    }
  }

  private deliverDataFrame(opcode: number, payload: Buffer): void {
    if (opcode === OP_TEXT) {
      this.emitMessage(payload.toString("utf8"));
    } else {
      this.emitMessage(new Uint8Array(payload));
    }
  }

  send(data: string | Uint8Array | ArrayBuffer): void {
    if (this.readyState !== 1 || !this.socket || this.socket.destroyed) {
      throw new Error("DirectNodeWebSocket is not open");
    }
    if (typeof data === "string") {
      this.socket.write(encodeClientWsFrame(OP_TEXT, Buffer.from(data, "utf8")));
      return;
    }
    const buf =
      data instanceof Uint8Array
        ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
        : Buffer.from(data);
    this.socket.write(encodeClientWsFrame(OP_BINARY, buf));
  }

  close(code = 1000, reason = ""): void {
    if (this.closed) return;
    if (this.readyState === 1 && this.socket && !this.socket.destroyed) {
      this.readyState = 2;
      const reasonBuf = Buffer.from(reason, "utf8").subarray(0, 123);
      const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      try {
        this.socket.write(encodeClientWsFrame(OP_CLOSE, payload));
      } catch {
        // Ignore write errors while closing.
      }
    }
    this.emitClose(code, reason);
  }
}
