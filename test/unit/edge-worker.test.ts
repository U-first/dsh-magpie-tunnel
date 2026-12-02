import { afterEach, describe, expect, it, vi } from "vitest";
import { TunnelDurableObject, type WorkerEnv } from "../../src/edge/worker.js";

const OriginalResponse = globalThis.Response;
const originalWebSocketPair = (globalThis as Record<string, unknown>).WebSocketPair;
const originalWsPair = (globalThis as Record<string, unknown>).WebSocketRequestResponsePair;

class MockCfResponse {
  status: number;
  headers: Headers;
  webSocket?: unknown;
  body: BodyInit | null;

  constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
    this.body = body ?? null;
    this.status = init?.status ?? 200;
    this.headers = new Headers(init?.headers);
    this.webSocket = init?.webSocket;
  }
}

function createDurableObject(secret = "worker-test-secret") {
  const accepted: unknown[] = [];
  const ctx = {
    acceptWebSocket: vi.fn((ws: unknown) => accepted.push(ws)),
    getWebSockets: vi.fn(() => []),
    setWebSocketAutoResponse: vi.fn(),
  };
  const env = {
    TUNNEL_DO: {
      idFromName: vi.fn(),
      get: vi.fn(),
    },
    TUNNEL_SECRET: secret,
  } as unknown as WorkerEnv;
  return { obj: new TunnelDurableObject(ctx, env), ctx, accepted };
}

describe("TunnelDurableObject /_dmt/connect handshake (P1-1)", () => {
  afterEach(() => {
    globalThis.Response = OriginalResponse;
    if (originalWebSocketPair === undefined) {
      delete (globalThis as Record<string, unknown>).WebSocketPair;
    } else {
      (globalThis as Record<string, unknown>).WebSocketPair = originalWebSocketPair;
    }
    if (originalWsPair === undefined) {
      delete (globalThis as Record<string, unknown>).WebSocketRequestResponsePair;
    } else {
      (globalThis as Record<string, unknown>).WebSocketRequestResponsePair = originalWsPair;
    }
  });

  it("returns x-dmt-protocol: 1 and selected subprotocol on 101 WebSocket upgrade", async () => {
    const makeSocket = () => ({ send: vi.fn(), close: vi.fn() });
    (globalThis as Record<string, unknown>).WebSocketPair = class {
      0 = makeSocket();
      1 = makeSocket();
    };
    (globalThis as Record<string, unknown>).WebSocketRequestResponsePair = class {
      constructor(public req: string, public res: string) {}
    };
    globalThis.Response = MockCfResponse as unknown as typeof Response;

    const { obj, ctx } = createDurableObject("my-secret-123");
    const req = new Request("https://magpie.example.com/_dmt/connect", {
      headers: {
        upgrade: "websocket",
        "sec-websocket-protocol": "dmt.v1, dmt.auth.my-secret-123",
      },
    });

    const res = (await obj.fetch(req)) as unknown as MockCfResponse;
    expect(res.status).toBe(101);
    expect(res.headers.get("x-dmt-protocol")).toBe("1");
    expect(res.headers.get("sec-websocket-protocol")).toBe("dmt.v1");
    expect(res.webSocket).toBeDefined();
    expect(ctx.acceptWebSocket).toHaveBeenCalledTimes(1);
  });

  it("returns x-dmt-protocol: 1 for Bearer auth upgrade and rejects wrong secrets with 401", async () => {
    const makeSocket = () => ({ send: vi.fn(), close: vi.fn() });
    (globalThis as Record<string, unknown>).WebSocketPair = class {
      0 = makeSocket();
      1 = makeSocket();
    };
    globalThis.Response = MockCfResponse as unknown as typeof Response;

    const { obj } = createDurableObject("my-secret-123");

    const badReq = new Request("https://magpie.example.com/_dmt/connect", {
      headers: {
        upgrade: "websocket",
        authorization: "Bearer wrong-secret",
      },
    });
    const badRes = (await obj.fetch(badReq)) as unknown as MockCfResponse;
    expect(badRes.status).toBe(401);

    const okReq = new Request("https://magpie.example.com/_dmt/connect", {
      headers: {
        upgrade: "websocket",
        authorization: "Bearer my-secret-123",
        "x-dmt-protocol": "1",
      },
    });
    const okRes = (await obj.fetch(okReq)) as unknown as MockCfResponse;
    expect(okRes.status).toBe(101);
    expect(okRes.headers.get("x-dmt-protocol")).toBe("1");
    expect(okRes.headers.get("sec-websocket-protocol")).toBeNull();
  });
});
