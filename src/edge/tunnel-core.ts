import {
  DEFAULT_INITIAL_WINDOW_BYTES,
  decodeFrame,
  encodeFrame,
  filterForwardedHeaders,
  FrameType,
  HEARTBEAT_PING,
  HEARTBEAT_PONG,
  isSensitiveBlockedPath,
  MAX_DATA_CHUNK_BYTES,
  ReceiveWindow,
  SendWindow,
  type HeaderEntry,
} from "../protocol/index.js";

export interface EdgeWebSocketLike {
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(code?: number, reason?: string): void;
  readyState?: number;
}

export interface EdgeTunnelRelayOptions {
  /** Max time waiting for local gateway response headers (default: 5 min for deep thinking models). */
  headTimeoutMs?: number;
  /** Max simultaneous in-flight HTTP streams over the single control socket. */
  maxConcurrentStreams?: number;
  /** Initial per-stream flow-control window in bytes. */
  initialWindowBytes?: number;
  /** Global pending response body memory budget across all streams (default: 96 MiB). */
  maxTotalPendingBytes?: number;
}

interface ActiveEdgeStream {
  streamId: number;
  abortController: AbortController;
  sendWindow: SendWindow;
  recvWindow: ReceiveWindow;
  headResolved: boolean;
  resolveHead: (res: Response) => void;
  rejectHead: (err: Error) => void;
  headTimer: ReturnType<typeof setTimeout>;
  bodyController: ReadableStreamDefaultController<Uint8Array> | null;
  pendingChunks: Uint8Array[];
  remoteEnded: boolean;
  closed: boolean;
}

const DEFAULT_HEAD_TIMEOUT_MS = 300_000;
const DEFAULT_MAX_CONCURRENT_STREAMS = 256;
const DEFAULT_MAX_TOTAL_PENDING_BYTES = 96 * 1024 * 1024;

function jsonErrorResponse(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function isNullBodyStatus(status: number): boolean {
  return status === 101 || status === 204 || status === 205 || status === 304;
}

/**
 * Pure Web-Standards edge relay shared by the Cloudflare Durable Object
 * (`src/edge/worker.ts`) and local Node.js integration tests.
 */
export class EdgeTunnelRelay {
  private readonly headTimeoutMs: number;
  private readonly maxConcurrentStreams: number;
  private readonly initialWindowBytes: number;
  private readonly maxTotalPendingBytes: number;

  private controlSocket: EdgeWebSocketLike | null = null;
  private nextStreamId = 1;
  private totalPendingBytes = 0;
  private readonly streams = new Map<number, ActiveEdgeStream>();

  constructor(options: EdgeTunnelRelayOptions = {}) {
    this.headTimeoutMs = options.headTimeoutMs ?? DEFAULT_HEAD_TIMEOUT_MS;
    this.maxConcurrentStreams = options.maxConcurrentStreams ?? DEFAULT_MAX_CONCURRENT_STREAMS;
    this.initialWindowBytes = options.initialWindowBytes ?? DEFAULT_INITIAL_WINDOW_BYTES;
    this.maxTotalPendingBytes = options.maxTotalPendingBytes ?? DEFAULT_MAX_TOTAL_PENDING_BYTES;
  }

  get isConnected(): boolean {
    return this.controlSocket !== null;
  }

  get activeStreamCount(): number {
    return this.streams.size;
  }

  get pendingBytes(): number {
    return this.totalPendingBytes;
  }

  attachControlSocket(ws: EdgeWebSocketLike): void {
    const previous = this.controlSocket;
    if (previous && previous !== ws) {
      this.failAllStreams("Tunnel replaced by a newer connection", 502);
      try {
        previous.close(4001, "Replaced by newer tunnel connection");
      } catch {
        // Ignore close errors on already-dead sockets.
      }
    }
    this.controlSocket = ws;
  }

  detachControlSocket(ws?: EdgeWebSocketLike, reason = "Tunnel disconnected"): void {
    if (ws && this.controlSocket !== ws) {
      return;
    }
    this.controlSocket = null;
    this.failAllStreams(reason, 502);
  }

  private sendFrame(frameBytes: Uint8Array): boolean {
    const ws = this.controlSocket;
    if (!ws) return false;
    try {
      ws.send(frameBytes);
      return true;
    } catch {
      this.detachControlSocket(ws, "Control WebSocket send failed");
      return false;
    }
  }

  private sendReset(streamId: number, reason: string): void {
    this.sendFrame(
      encodeFrame({
        type: FrameType.RESET,
        streamId,
        reason,
      }),
    );
  }

  private cleanupStream(stream: ActiveEdgeStream): void {
    if (stream.closed) return;
    stream.closed = true;
    clearTimeout(stream.headTimer);
    if (stream.pendingChunks.length > 0) {
      let released = 0;
      for (const chunk of stream.pendingChunks) {
        released += chunk.byteLength;
      }
      stream.pendingChunks.length = 0;
      this.totalPendingBytes = Math.max(0, this.totalPendingBytes - released);
    }
    stream.sendWindow.close("Stream closed");
    stream.abortController.abort();
    this.streams.delete(stream.streamId);
  }

  private failStream(stream: ActiveEdgeStream, reason: string, httpStatus = 502): void {
    if (stream.closed) return;
    const headWasResolved = stream.headResolved;
    const bodyController = stream.bodyController;
    this.cleanupStream(stream);

    if (!headWasResolved) {
      stream.headResolved = true;
      stream.resolveHead(jsonErrorResponse(httpStatus, reason));
    } else if (bodyController) {
      try {
        bodyController.error(new Error(reason));
      } catch {
        // Ignore already closed/errored stream controllers.
      }
    }
  }

  private failAllStreams(reason: string, httpStatus = 502): void {
    for (const stream of Array.from(this.streams.values())) {
      this.failStream(stream, reason, httpStatus);
    }
  }

  private grantWindowIfNeeded(stream: ActiveEdgeStream, consumedBytes: number): void {
    if (stream.closed || stream.remoteEnded) return;
    const grant = stream.recvWindow.onConsume(consumedBytes);
    if (grant > 0) {
      this.sendFrame(
        encodeFrame({
          type: FrameType.WINDOW,
          streamId: stream.streamId,
          grantBytes: grant,
        }),
      );
    }
  }

  private flushPendingToController(stream: ActiveEdgeStream): void {
    const controller = stream.bodyController;
    if (!controller || stream.closed) return;

    while (stream.pendingChunks.length > 0) {
      if (controller.desiredSize !== null && controller.desiredSize <= 0) {
        return;
      }
      const chunk = stream.pendingChunks.shift()!;
      this.totalPendingBytes = Math.max(0, this.totalPendingBytes - chunk.byteLength);
      try {
        controller.enqueue(chunk);
      } catch {
        this.cleanupStream(stream);
        return;
      }
      this.grantWindowIfNeeded(stream, chunk.byteLength);
    }

    if (stream.remoteEnded) {
      this.cleanupStream(stream);
      try {
        controller.close();
      } catch {
        // Ignore duplicate close.
      }
    }
  }

  handleControlMessage(data: string | ArrayBuffer | Uint8Array): void {
    if (typeof data === "string") {
      if (data === HEARTBEAT_PING) {
        try {
          this.controlSocket?.send(HEARTBEAT_PONG);
        } catch {
          // Ignore transient send error.
        }
      }
      return;
    }

    let frame;
    try {
      frame = decodeFrame(data);
    } catch {
      const ws = this.controlSocket;
      this.detachControlSocket(ws ?? undefined, "Protocol error: malformed frame");
      try {
        ws?.close(1002, "Protocol error");
      } catch {
        // Ignore close error.
      }
      return;
    }

    if (frame.type === FrameType.OPEN) {
      const ws = this.controlSocket;
      this.detachControlSocket(ws ?? undefined, "Protocol error: unexpected OPEN from client");
      try {
        ws?.close(1002, "Unexpected OPEN frame");
      } catch {
        // Ignore close error.
      }
      return;
    }

    const stream = this.streams.get(frame.streamId);
    if (!stream || stream.closed) {
      return;
    }

    switch (frame.type) {
      case FrameType.HEAD: {
        if (stream.headResolved) {
          this.sendReset(stream.streamId, "duplicate_head");
          this.failStream(stream, "Protocol error: duplicate HEAD", 502);
          return;
        }
        clearTimeout(stream.headTimer);
        stream.headResolved = true;

        const headers = new Headers();
        try {
          for (const [k, v] of filterForwardedHeaders(frame.payload.headers)) {
            headers.append(k, v);
          }
        } catch (err) {
          this.sendReset(stream.streamId, "invalid_response_head");
          this.cleanupStream(stream);
          stream.resolveHead(
            jsonErrorResponse(
              502,
              `Invalid upstream response head: ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
          return;
        }

        const hasBody = frame.payload.hasBody && !isNullBodyStatus(frame.payload.status);
        if (!hasBody) {
          let response: Response;
          try {
            response = new Response(null, { status: frame.payload.status, headers });
          } catch (err) {
            this.sendReset(stream.streamId, "invalid_response_head");
            this.cleanupStream(stream);
            stream.resolveHead(
              jsonErrorResponse(
                502,
                `Invalid upstream response head: ${err instanceof Error ? err.message : String(err)}`,
              ),
            );
            return;
          }
          this.cleanupStream(stream);
          stream.resolveHead(response);
          return;
        }

        const readable = new ReadableStream<Uint8Array>({
          start: (controller) => {
            stream.bodyController = controller;
            this.flushPendingToController(stream);
          },
          pull: () => {
            this.flushPendingToController(stream);
          },
          cancel: () => {
            if (!stream.closed) {
              this.sendReset(stream.streamId, "client_aborted");
              this.cleanupStream(stream);
            }
          },
        });

        let response: Response;
        try {
          response = new Response(readable, { status: frame.payload.status, headers });
        } catch (err) {
          this.sendReset(stream.streamId, "invalid_response_head");
          this.cleanupStream(stream);
          stream.resolveHead(
            jsonErrorResponse(
              502,
              `Invalid upstream response head: ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
          return;
        }

        stream.resolveHead(response);
        return;
      }

      case FrameType.DATA: {
        if (!stream.headResolved) {
          this.sendReset(stream.streamId, "data_before_head");
          this.failStream(stream, "Protocol error: DATA before HEAD", 502);
          return;
        }
        if (!stream.recvWindow.onReceive(frame.payload.byteLength)) {
          this.sendReset(stream.streamId, "window_exceeded");
          this.failStream(stream, "Protocol error: receive window exceeded", 502);
          return;
        }
        if (this.totalPendingBytes + frame.payload.byteLength > this.maxTotalPendingBytes) {
          this.sendReset(stream.streamId, "global_buffer_exceeded");
          this.failStream(stream, "Gateway buffer limit exceeded", 503);
          return;
        }
        this.totalPendingBytes += frame.payload.byteLength;
        stream.pendingChunks.push(frame.payload);
        this.flushPendingToController(stream);
        return;
      }

      case FrameType.END: {
        stream.remoteEnded = true;
        if (!stream.headResolved) {
          this.failStream(stream, "Origin closed before sending headers", 502);
          return;
        }
        this.flushPendingToController(stream);
        return;
      }

      case FrameType.RESET: {
        this.failStream(stream, frame.reason || "Stream reset by local tunnel", 502);
        return;
      }

      case FrameType.WINDOW: {
        stream.sendWindow.grant(frame.grantBytes);
        return;
      }
    }
  }

  /**
   * Handles a public HTTPS request arriving at the Cloudflare Worker and
   * multiplexes it over the active local control WebSocket.
   */
  async handlePublicRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const fullPath = `${url.pathname}${url.search}`;

    if (isSensitiveBlockedPath(fullPath)) {
      return jsonErrorResponse(403, "Forbidden: sensitive path blocked by edge tunnel guard");
    }

    if (!this.controlSocket) {
      return jsonErrorResponse(503, "Tunnel offline: local Magpie connector is not connected");
    }

    if (this.streams.size >= this.maxConcurrentStreams) {
      return jsonErrorResponse(503, "Tunnel busy: max concurrent streams reached");
    }

    const streamId = this.nextStreamId++;
    if (this.nextStreamId > 0xfffffffe) {
      this.nextStreamId = 1;
    }

    const method = request.method.toUpperCase();
    const hasBody = Boolean(request.body) && method !== "GET" && method !== "HEAD";

    const rawHeaders: HeaderEntry[] = [];
    request.headers.forEach((value, key) => {
      rawHeaders.push([key, value]);
    });
    // Strip client-supplied forwarding headers and rebuild authoritatively so local Magpie
    // cannot be spoofed into treating an external request as loopback.
    const forwardedHeaders = filterForwardedHeaders(rawHeaders).filter(
      ([k]) => k !== "x-forwarded-for" && k !== "x-forwarded-proto",
    );

    const clientIp = request.headers.get("cf-connecting-ip") ?? "0.0.0.0";
    forwardedHeaders.push(["x-forwarded-for", clientIp]);
    forwardedHeaders.push(["x-forwarded-proto", url.protocol.replace(":", "") || "https"]);

    const abortController = new AbortController();

    let resolveHead!: (res: Response) => void;
    let rejectHead!: (err: Error) => void;
    const headPromise = new Promise<Response>((resolve, reject) => {
      resolveHead = resolve;
      rejectHead = reject;
    });

    const stream: ActiveEdgeStream = {
      streamId,
      abortController,
      sendWindow: new SendWindow(this.initialWindowBytes),
      recvWindow: new ReceiveWindow({ initialWindowBytes: this.initialWindowBytes }),
      headResolved: false,
      resolveHead,
      rejectHead,
      headTimer: setTimeout(() => {
        if (!stream.headResolved && !stream.closed) {
          this.sendReset(streamId, "head_timeout");
          this.failStream(stream, "Gateway timeout waiting for local origin response headers", 504);
        }
      }, this.headTimeoutMs),
      bodyController: null,
      pendingChunks: [],
      remoteEnded: false,
      closed: false,
    };

    this.streams.set(streamId, stream);

    const onClientAbort = () => {
      if (!stream.closed) {
        this.sendReset(streamId, "client_aborted");
        this.cleanupStream(stream);
      }
    };
    if (request.signal) {
      if (request.signal.aborted) {
        onClientAbort();
        return jsonErrorResponse(499, "Client closed request");
      }
      request.signal.addEventListener("abort", onClientAbort, { once: true });
    }

    const sentOpen = this.sendFrame(
      encodeFrame({
        type: FrameType.OPEN,
        streamId,
        payload: {
          method,
          path: fullPath,
          headers: forwardedHeaders,
          hasBody,
        },
      }),
    );

    if (!sentOpen) {
      this.cleanupStream(stream);
      return jsonErrorResponse(503, "Tunnel offline: failed to dispatch OPEN frame");
    }

    if (hasBody && request.body) {
      void this.pumpRequestBody(stream, request.body);
    }

    return headPromise;
  }

  private async pumpRequestBody(
    stream: ActiveEdgeStream,
    body: ReadableStream<Uint8Array>,
  ): Promise<void> {
    const reader = body.getReader();
    try {
      while (!stream.closed) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        let offset = 0;
        while (offset < value.byteLength && !stream.closed) {
          const remaining = value.byteLength - offset;
          const chunkLimit = Math.min(remaining, MAX_DATA_CHUNK_BYTES);
          const allowed = await stream.sendWindow.acquire(
            chunkLimit,
            stream.abortController.signal,
          );
          if (stream.closed) return;

          const slice = value.subarray(offset, offset + allowed);
          const ok = this.sendFrame(
            encodeFrame({
              type: FrameType.DATA,
              streamId: stream.streamId,
              payload: slice,
            }),
          );
          if (!ok) return;
          offset += allowed;
        }
      }

      if (!stream.closed) {
        this.sendFrame(encodeFrame({ type: FrameType.END, streamId: stream.streamId }));
      }
    } catch {
      if (!stream.closed) {
        this.sendReset(stream.streamId, "request_body_error");
        this.failStream(stream, "Failed streaming request body through tunnel", 502);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Ignore release errors.
      }
    }
  }
}
