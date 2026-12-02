/**
 * Cloudflare Worker + Hibernatable Durable Object entry point for the
 * zero-binary `worker-ws` engine.
 *
 * Deployed as a single ~8 KB ES module into the user's own Cloudflare account
 * with zero third-party dependencies.
 */

import {
  AUTH_SUBPROTOCOL_PREFIX,
  HEARTBEAT_PING,
  HEARTBEAT_PONG,
  PROTOCOL_HEADER,
  PROTOCOL_SUBPROTOCOL,
  PROTOCOL_VERSION,
} from "../protocol/index.js";
import { EdgeTunnelRelay, type EdgeWebSocketLike } from "./tunnel-core.js";

// Minimal ambient Cloudflare Workers runtime interfaces (zero extra @types packages).
interface CfWebSocket extends EdgeWebSocketLike {
  accept?: () => void;
}

interface CfWebSocketPair {
  0: CfWebSocket;
  1: CfWebSocket;
}

declare const WebSocketPair: new () => CfWebSocketPair;
declare const WebSocketRequestResponsePair: new (request: string, response: string) => unknown;

interface CfDurableObjectState {
  acceptWebSocket(ws: CfWebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): CfWebSocket[];
  setWebSocketAutoResponse(pair: unknown): void;
}

interface CfDurableObjectStub {
  fetch(request: Request): Promise<Response>;
}

interface CfDurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): CfDurableObjectStub;
}

export interface WorkerEnv {
  TUNNEL_DO: CfDurableObjectNamespace;
  TUNNEL_SECRET: string;
}

const CONTROL_TAG = "dmt-control";
const CONNECT_PATH = "/_dmt/connect";
const HEALTH_PATH = "/_dmt/health";

function timingSafeEqualString(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function extractConnectAuth(request: Request): {
  secret: string | null;
  selectedSubprotocol: string | null;
} {
  // 1. Standard WHATWG WebSocket subprotocol auth: "dmt.v1, dmt.auth.<secret>"
  const protoHeader = request.headers.get("sec-websocket-protocol");
  if (protoHeader) {
    const parts = protoHeader
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const hasProto = parts.includes(PROTOCOL_SUBPROTOCOL);
    const authEntry = parts.find((p) => p.startsWith(AUTH_SUBPROTOCOL_PREFIX));
    if (hasProto && authEntry) {
      return {
        secret: authEntry.slice(AUTH_SUBPROTOCOL_PREFIX.length),
        selectedSubprotocol: PROTOCOL_SUBPROTOCOL,
      };
    }
  }

  // 2. Authorization: Bearer <secret> header fallback
  const authHeader = request.headers.get("authorization");
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const protoVer = request.headers.get(PROTOCOL_HEADER);
    if (!protoVer || protoVer === String(PROTOCOL_VERSION)) {
      return {
        secret: authHeader.replace(/^Bearer\s+/i, "").trim(),
        selectedSubprotocol: null,
      };
    }
  }

  return { secret: null, selectedSubprotocol: null };
}

export class TunnelDurableObject {
  private readonly ctx: CfDurableObjectState;
  private readonly env: WorkerEnv;
  private readonly relay: EdgeTunnelRelay;

  constructor(ctx: CfDurableObjectState, env: WorkerEnv) {
    this.ctx = ctx;
    this.env = env;
    this.relay = new EdgeTunnelRelay();

    // Auto-reply heartbeats at the Cloudflare runtime layer without waking the DO.
    if (typeof WebSocketRequestResponsePair === "function") {
      this.ctx.setWebSocketAutoResponse(
        new WebSocketRequestResponsePair(HEARTBEAT_PING, HEARTBEAT_PONG),
      );
    }

    // Re-attach an already-hibernated control WebSocket if the DO just woke up.
    const existing = this.ctx.getWebSockets(CONTROL_TAG);
    const latest = existing[existing.length - 1];
    if (latest) {
      this.relay.attachControlSocket(latest);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === HEALTH_PATH) {
      return new Response(
        JSON.stringify({
          ok: true,
          protocol: PROTOCOL_VERSION,
          connected: this.relay.isConnected,
          activeStreams: this.relay.activeStreamCount,
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
          },
        },
      );
    }

    if (url.pathname === CONNECT_PATH) {
      const upgrade = request.headers.get("upgrade");
      if (!upgrade || upgrade.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 426 });
      }

      const expectedSecret = (this.env.TUNNEL_SECRET ?? "").trim();
      const { secret, selectedSubprotocol } = extractConnectAuth(request);
      if (!expectedSecret || !secret || !timingSafeEqualString(secret, expectedSecret)) {
        return new Response(JSON.stringify({ error: "Unauthorized tunnel connector" }), {
          status: 401,
          headers: { "content-type": "application/json; charset=utf-8" },
        });
      }

      const pair = new WebSocketPair();
      const clientSocket = pair[0];
      const serverSocket = pair[1];

      this.ctx.acceptWebSocket(serverSocket, [CONTROL_TAG]);
      this.relay.attachControlSocket(serverSocket);

      const headers = new Headers();
      headers.set("x-dmt-protocol", String(PROTOCOL_VERSION));
      if (selectedSubprotocol) {
        headers.set("sec-websocket-protocol", selectedSubprotocol);
      }

      return new Response(null, {
        status: 101,
        headers,
        webSocket: clientSocket,
      } as ResponseInit & { webSocket: CfWebSocket });
    }

    return this.relay.handlePublicRequest(request);
  }

  webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer): void {
    this.relay.attachControlSocket(ws);
    this.relay.handleControlMessage(message);
  }

  webSocketClose(ws: CfWebSocket, _code: number, reason: string): void {
    this.relay.detachControlSocket(ws, reason || "Control WebSocket closed");
  }

  webSocketError(ws: CfWebSocket): void {
    this.relay.detachControlSocket(ws, "Control WebSocket error");
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const id = env.TUNNEL_DO.idFromName("primary");
    const stub = env.TUNNEL_DO.get(id);
    return stub.fetch(request);
  },
};
