import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EdgeTunnelRelay, type EdgeWebSocketLike } from "../../src/edge/tunnel-core.js";
import {
  type ClientWebSocketFactory,
  type ClientWebSocketLike,
  WorkerWsTunnelEngine,
} from "../../src/host/engines/worker-ws/engine.js";
import { TunnelManager } from "../../src/host/tunnel-manager.js";
import {
  AUTH_SUBPROTOCOL_PREFIX,
  decodeFrame,
  encodeFrame,
  FrameType,
  PROTOCOL_SUBPROTOCOL,
} from "../../src/protocol/index.js";

/**
 * Deterministic in-memory paired WebSocket connecting a real `WorkerWsTunnelEngine`
 * to a real `EdgeTunnelRelay` over the exact `dmt.v1` binary wire protocol.
 */
function createPairedWebSocketBridge(relay: EdgeTunnelRelay, expectedSecret: string): {
  factory: ClientWebSocketFactory;
  connections: number;
  forceDrop: () => void;
} {
  let activeEdgeClose: (() => void) | null = null;

  const bridge = {
    connections: 0,
    forceDrop: () => {
      activeEdgeClose?.();
    },
    factory: (_url: string, protocols: string[]): ClientWebSocketLike => {
      bridge.connections += 1;
      const listeners: Record<string, Array<(ev: unknown) => void>> = {
        open: [],
        message: [],
        close: [],
        error: [],
      };
      let state = 0; // CONNECTING

      const emit = (type: string, ev?: unknown) => {
        for (const fn of [...(listeners[type] ?? [])]) {
          fn(ev);
        }
      };

      const edgeSide: EdgeWebSocketLike = {
        send: (data) => {
          if (state !== 1) return;
          const payload =
            typeof data === "string"
              ? data
              : data instanceof Uint8Array
                ? new Uint8Array(data)
                : new Uint8Array(data);
          queueMicrotask(() => {
            if (state === 1) emit("message", { data: payload });
          });
        },
        close: (code = 1000, reason = "") => {
          if (state === 3) return;
          state = 3;
          relay.detachControlSocket(edgeSide, reason || "Closed");
          queueMicrotask(() => emit("close", { code, reason }));
        },
      };

      const clientSide: ClientWebSocketLike = {
        get readyState() {
          return state;
        },
        binaryType: "arraybuffer",
        send: (data) => {
          if (state !== 1) throw new Error("Socket not open");
          const payload =
            typeof data === "string"
              ? data
              : data instanceof Uint8Array
                ? new Uint8Array(data)
                : new Uint8Array(data);
          queueMicrotask(() => {
            if (state === 1) relay.handleControlMessage(payload);
          });
        },
        close: (code = 1000, reason = "") => {
          if (state === 3) return;
          state = 3;
          relay.detachControlSocket(edgeSide, reason || "Client closed");
          queueMicrotask(() => emit("close", { code, reason }));
        },
        addEventListener: (type: string, listener: (ev: never) => void) => {
          listeners[type]?.push(listener as (ev: unknown) => void);
        },
      };

      activeEdgeClose = () => edgeSide.close(1006, "Simulated network drop");

      // Validate subprotocol handshake identically to src/edge/worker.ts
      const hasProtocol = protocols.includes(PROTOCOL_SUBPROTOCOL);
      const authProto = protocols.find((p) => p.startsWith(AUTH_SUBPROTOCOL_PREFIX));
      const presentedSecret = authProto ? authProto.slice(AUTH_SUBPROTOCOL_PREFIX.length) : "";

      queueMicrotask(() => {
        if (!hasProtocol || presentedSecret !== expectedSecret) {
          state = 3;
          emit("error", new Error("401 Unauthorized"));
          emit("close", { code: 1006, reason: "Unauthorized" });
          return;
        }
        state = 1; // OPEN
        relay.attachControlSocket(edgeSide);
        emit("open");
      });

      return clientSide;
    },
  };

  return bridge;
}

describe("worker-ws zero-binary end-to-end tunnel (EdgeTunnelRelay <-> WorkerWsTunnelEngine <-> Mock Magpie)", () => {
  const EXPECTED_MAGPIE_KEY = "sk-magpie-e2e-secret-key";
  const EXPECTED_WORKER_SECRET = "worker-tunnel-secret-999";

  let originServer: http.Server;
  let originUrl: string;
  let tmpDir: string;
  let sseAbortedResolve: (() => void) | null = null;
  let sseAbortedPromise: Promise<void>;
  let sensitiveHitCount = 0;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "dmt-ws-e2e-"));
    sensitiveHitCount = 0;
    sseAbortedPromise = new Promise<void>((resolve) => {
      sseAbortedResolve = resolve;
    });

    originServer = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      if (url.pathname.includes(".env") || url.pathname.includes(".git")) {
        sensitiveHitCount += 1;
      }

      // Gate 1: /v1/models requires Magpie Bearer auth
      if (url.pathname === "/v1/models") {
        if (req.headers.authorization !== `Bearer ${EXPECTED_MAGPIE_KEY}`) {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "unauthorized" }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ object: "list", data: [{ id: "deepseek-reasoner" }] }));
        return;
      }

      // Incremental SSE stream for testing zero-buffer streaming + remote cancel propagation
      if (url.pathname === "/v1/chat/completions") {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache",
        });
        let seq = 0;
        const sendTick = () => {
          seq += 1;
          res.write(`data: {"seq":${seq}}\n\n`);
          if (seq >= 20) {
            clearInterval(timer);
            res.end("data: [DONE]\n\n");
          }
        };
        sendTick();
        const timer = setInterval(sendTick, 25);

        const onAbort = () => {
          clearInterval(timer);
          sseAbortedResolve?.();
        };
        req.on("close", onAbort);
        res.on("close", onAbort);
        return;
      }

      // Large binary echo endpoint to test 64 KiB chunking + sliding-window backpressure
      if (url.pathname === "/v1/echo") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const body = Buffer.concat(chunks);
          const digest = createHash("sha256").update(body).digest("hex");
          res.writeHead(200, {
            "content-type": "application/octet-stream",
            "x-echo-sha256": digest,
            "x-echo-bytes": String(body.byteLength),
          });
          res.end(body);
        });
        return;
      }

      // Allowed /.well-known check
      if (url.pathname === "/.well-known/health") {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end("well-known-ok");
        return;
      }

      res.writeHead(404);
      res.end("not found");
    });

    await new Promise<void>((resolve) => {
      originServer.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = originServer.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind mock Magpie");
    originUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => originServer.close(() => resolve()));
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("runs full TunnelManager lifecycle, streams SSE incrementally, aborts on remote cancel, handles >1 MiB backpressure, and blocks sensitive paths", async () => {
    // Use a tight 128 KiB initial window so a 1.5 MiB transfer MUST exercise multiple WINDOW grants
    const initialWindowBytes = 128 * 1024;
    const relay = new EdgeTunnelRelay({ initialWindowBytes });
    const bridge = createPairedWebSocketBridge(relay, EXPECTED_WORKER_SECRET);

    const wsEngine = new WorkerWsTunnelEngine({
      webSocketFactory: bridge.factory,
      heartbeatIntervalMs: 5_000,
      heartbeatTimeoutMs: 2_000,
      initialWindowBytes,
    });

    const mgr = new TunnelManager({
      dataDir: tmpDir,
      engines: new Map([[wsEngine.id, wsEngine]]),
    });

    await mgr.updateConfig({
      engine: "worker-ws",
      workerUrl: "https://magpie.example.com",
      workerSecret: EXPECTED_WORKER_SECRET,
      originUrl,
      readyTimeoutMs: 5_000,
    });

    const startRes = await mgr.start();
    expect(startRes.ok).toBe(true);
    expect(startRes.snapshot.phase).toBe("running");
    expect(startRes.snapshot.engineId).toBe("worker-ws");
    expect(startRes.snapshot.pid).toBeNull();
    expect(startRes.snapshot.binaryInfo?.source).toBe("builtin");
    expect(startRes.snapshot.publicUrl).toBe("https://magpie.example.com");
    expect(startRes.snapshot.hasWorkerSecret).toBe(true);
    expect(relay.isConnected).toBe(true);

    // 1. Auth preservation: unauthenticated /v1/models -> 401, authenticated -> 200
    const res401 = await relay.handlePublicRequest(new Request("https://magpie.example.com/v1/models"));
    expect(res401.status).toBe(401);

    const res200 = await relay.handlePublicRequest(
      new Request("https://magpie.example.com/v1/models", {
        headers: { Authorization: `Bearer ${EXPECTED_MAGPIE_KEY}` },
      }),
    );
    expect(res200.status).toBe(200);
    const modelsJson = (await res200.json()) as { data: Array<{ id: string }> };
    expect(modelsJson.data[0]?.id).toBe("deepseek-reasoner");

    // 2. Sensitive path guard blocks at Edge without ever touching local Magpie
    const envRes = await relay.handlePublicRequest(new Request("https://magpie.example.com/.env"));
    const gitRes = await relay.handlePublicRequest(
      new Request("https://magpie.example.com/.git/config"),
    );
    const wellKnownRes = await relay.handlePublicRequest(
      new Request("https://magpie.example.com/.well-known/health"),
    );
    expect(envRes.status).toBe(403);
    expect(gitRes.status).toBe(403);
    expect(sensitiveHitCount).toBe(0);
    expect(wellKnownRes.status).toBe(200);
    expect(await wellKnownRes.text()).toBe("well-known-ok");

    // 3. Incremental SSE streaming + remote cancel -> immediate local Magpie abort
    const sseRes = await relay.handlePublicRequest(
      new Request("https://magpie.example.com/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "deepseek-reasoner", stream: true }),
      }),
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    const firstRead = await reader.read();
    expect(firstRead.done).toBe(false);
    const firstChunkText = decoder.decode(firstRead.value);
    expect(firstChunkText).toContain('data: {"seq":1}');

    // Cancel after receiving first token (before seq=20 completes)
    await reader.cancel("user_clicked_stop");

    // Local Magpie must see request close promptly (< 1s)
    await Promise.race([
      sseAbortedPromise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Local Magpie did not receive abort after remote cancel")), 1_500),
      ),
    ]);

    // 4. Multi-megabyte (1.5 MiB) bidirectional transfer across 64 KiB DATA chunks + WINDOW grants
    const payloadSize = 1_536 * 1024; // 1.5 MiB (> 1 MiB CF WS limit & > 128 KiB initial window)
    const uploadBuf = new Uint8Array(payloadSize);
    for (let i = 0; i < uploadBuf.byteLength; i += 1) {
      uploadBuf[i] = (i * 31 + 17) & 0xff;
    }
    const expectedSha = createHash("sha256").update(uploadBuf).digest("hex");

    const echoRes = await relay.handlePublicRequest(
      new Request("https://magpie.example.com/v1/echo", {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: uploadBuf,
      }),
    );
    expect(echoRes.status).toBe(200);
    expect(echoRes.headers.get("x-echo-bytes")).toBe(String(payloadSize));
    expect(echoRes.headers.get("x-echo-sha256")).toBe(expectedSha);

    const downloaded = new Uint8Array(await echoRes.arrayBuffer());
    expect(downloaded.byteLength).toBe(payloadSize);
    const actualSha = createHash("sha256").update(downloaded).digest("hex");
    expect(actualSha).toBe(expectedSha);

    // 5. Clean stop detaches control socket and clears active streams
    const stopRes = await mgr.stop();
    expect(stopRes.ok).toBe(true);
    expect(stopRes.snapshot.phase).toBe("stopped");
    expect(relay.isConnected).toBe(false);
    expect(relay.activeStreamCount).toBe(0);
  });

  it("rejects startup cleanly when workerSecret mismatches Edge TUNNEL_SECRET", async () => {
    const relay = new EdgeTunnelRelay();
    const bridge = createPairedWebSocketBridge(relay, EXPECTED_WORKER_SECRET);
    const wsEngine = new WorkerWsTunnelEngine({ webSocketFactory: bridge.factory });

    const mgr = new TunnelManager({
      dataDir: tmpDir,
      engines: new Map([[wsEngine.id, wsEngine]]),
    });

    await mgr.updateConfig({
      engine: "worker-ws",
      workerUrl: "https://magpie.example.com",
      workerSecret: "wrong-secret",
      originUrl,
      readyTimeoutMs: 3_000,
    });

    const startRes = await mgr.start();
    expect(startRes.ok).toBe(false);
    expect(startRes.snapshot.phase).toBe("error");
    expect(relay.isConnected).toBe(false);
  });

  it("strips spoofed x-forwarded-for/proto headers and enforces maxTotalPendingBytes", async () => {
    const capturedOpenHeaders: Array<[string, string]> = [];
    const sentFrames: Uint8Array[] = [];
    const relay = new EdgeTunnelRelay({ maxTotalPendingBytes: 16 });

    const fakeSocket: EdgeWebSocketLike = {
      send(data) {
        if (data instanceof Uint8Array) {
          sentFrames.push(new Uint8Array(data));
          const frame = decodeFrame(data);
          if (frame.type === FrameType.OPEN) {
            capturedOpenHeaders.push(...frame.payload.headers);
            // Reply with HEAD + oversized DATA (> 16 bytes) to trigger global_buffer_exceeded
            relay.handleControlMessage(
              encodeFrame({
                type: FrameType.HEAD,
                streamId: frame.streamId,
                payload: { status: 200, headers: [["content-type", "application/octet-stream"]], hasBody: true },
              }),
            );
          }
        }
      },
      close() {},
    };

    relay.attachControlSocket(fakeSocket);

    const res = await relay.handlePublicRequest(
      new Request("https://magpie.example.com/v1/models", {
        headers: {
          "x-forwarded-for": "127.0.0.1",
          "x-forwarded-proto": "http",
          "cf-connecting-ip": "203.0.113.9",
        },
      }),
    );
    expect(res.status).toBe(200);

    // Spoofed headers must be stripped and rebuilt authoritatively
    expect(capturedOpenHeaders.filter(([k]) => k === "x-forwarded-for")).toEqual([
      ["x-forwarded-for", "203.0.113.9"],
    ]);
    expect(capturedOpenHeaders.filter(([k]) => k === "x-forwarded-proto")).toEqual([
      ["x-forwarded-proto", "https"],
    ]);

    // Push a 32-byte DATA frame while nobody is pulling from res.body -> exceeds 16-byte global cap
    const reader = res.body!.getReader();
    relay.handleControlMessage(
      encodeFrame({
        type: FrameType.DATA,
        streamId: 1,
        payload: new Uint8Array(32),
      }),
    );

    await expect(reader.read()).rejects.toThrow(/Gateway buffer limit exceeded/);
    expect(relay.pendingBytes).toBe(0);
    expect(relay.activeStreamCount).toBe(0);
    const resetFrame = sentFrames
      .map((raw) => decodeFrame(raw))
      .find((f) => f.type === FrameType.RESET);
    expect(resetFrame).toEqual({
      type: FrameType.RESET,
      streamId: 1,
      reason: "global_buffer_exceeded",
    });
  });

  it("returns 502 JSON and sends RESET when HEAD frame fails Response construction", async () => {
    const sentFrames: Uint8Array[] = [];
    const relay = new EdgeTunnelRelay();

    const fakeSocket: EdgeWebSocketLike = {
      send(data) {
        if (data instanceof Uint8Array) {
          sentFrames.push(new Uint8Array(data));
          const frame = decodeFrame(data);
          if (frame.type === FrameType.OPEN) {
            relay.handleControlMessage(
              encodeFrame({
                type: FrameType.HEAD,
                streamId: frame.streamId,
                payload: {
                  status: 200,
                  headers: [["invalid header name", "boom"]],
                  hasBody: false,
                },
              }),
            );
          }
        }
      },
      close() {},
    };

    relay.attachControlSocket(fakeSocket);
    const res = await relay.handlePublicRequest(new Request("https://magpie.example.com/v1/models"));
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toMatch(/Invalid upstream response head/i);
    const resetFrame = sentFrames
      .map((raw) => decodeFrame(raw))
      .find((f) => f.type === FrameType.RESET);
    expect(resetFrame).toEqual({
      type: FrameType.RESET,
      streamId: 1,
      reason: "invalid_response_head",
    });
  });
});
