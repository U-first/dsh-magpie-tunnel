import http from "node:http";
import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { DirectNodeWebSocket, WebSocketUpgradeError } from "../../src/host/net/direct-ws.js";
import { isWorkersDevHostname } from "../../src/host/net/doh-resolver.js";
import {
  normalizeHttpProxyUrl,
  parseWindowsInternetSettings,
} from "../../src/host/net/proxy-env.js";

describe("Host zero-dep network helpers (proxy-env, doh-resolver, direct-ws)", () => {
  it("normalizes HTTP/HTTPS proxy URLs and rejects invalid values", () => {
    expect(normalizeHttpProxyUrl("127.0.0.1:7897")).toBe("http://127.0.0.1:7897");
    expect(normalizeHttpProxyUrl("http://127.0.0.1:7897/")).toBe("http://127.0.0.1:7897");
    expect(normalizeHttpProxyUrl("https://proxy.local:8443")).toBe("https://proxy.local:8443");
    expect(normalizeHttpProxyUrl("socks5://127.0.0.1:1080")).toBeNull();
    expect(normalizeHttpProxyUrl("")).toBeNull();
  });

  it("parses Windows Internet Settings registry output accurately", () => {
    const enabled = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    127.0.0.1:7897
`;
    expect(parseWindowsInternetSettings(enabled)).toBe("http://127.0.0.1:7897");

    const perProtocol = `
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    http=127.0.0.1:7890;https=127.0.0.1:7897;ftp=127.0.0.1:7891
`;
    expect(parseWindowsInternetSettings(perProtocol)).toBe("http://127.0.0.1:7897");

    const disabled = `
    ProxyEnable    REG_DWORD    0x0
    ProxyServer    REG_SZ    127.0.0.1:7897
`;
    expect(parseWindowsInternetSettings(disabled)).toBeNull();
  });

  it("detects workers.dev hostnames safely without false positives", () => {
    expect(isWorkersDevHostname("dsh-magpie-tunnel.alice.workers.dev")).toBe(true);
    expect(isWorkersDevHostname("https://my-app.alice.workers.dev/")).toBe(true);
    expect(isWorkersDevHostname("workers.dev")).toBe(true);
    expect(isWorkersDevHostname("ws.ohmyai.de5.net")).toBe(false);
    expect(isWorkersDevHostname("fakeworkers.dev")).toBe(false);
  });

  it("completes RFC 6455 handshake, exchanges text/binary frames, and surfaces HTTP 401 cleanly", async () => {
    const server = http.createServer();
    const openSockets = new Set<import("node:stream").Duplex>();
    server.on("upgrade", (req, socket) => {
      openSockets.add(socket);
      socket.on("close", () => openSockets.delete(socket));
      const proto = String(req.headers["sec-websocket-protocol"] ?? "");
      if (proto.includes("dmt.auth.bad")) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 12\r\n\r\nUnauthorized");
        socket.end();
        return;
      }

      const key = String(req.headers["sec-websocket-key"] ?? "");
      const accept = crypto
        .createHash("sha1")
        .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest("base64");

      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n" +
          `Sec-WebSocket-Accept: ${accept}\r\n` +
          "Sec-WebSocket-Protocol: dmt.v1\r\n\r\n",
      );

      // Send a simple unmasked text frame "dmt:pong" followed by a binary frame [1, 2, 3]
      const textPayload = Buffer.from("dmt:pong", "utf8");
      const textFrame = Buffer.concat([Buffer.from([0x81, textPayload.length]), textPayload]);
      const binPayload = Buffer.from([1, 2, 3]);
      const binFrame = Buffer.concat([Buffer.from([0x82, binPayload.length]), binPayload]);
      socket.write(Buffer.concat([textFrame, binFrame]));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };

    try {
      // 1. Happy path: open + receive text + binary + clean close
      const received: unknown[] = [];
      await new Promise<void>((resolve, reject) => {
        const ws = new DirectNodeWebSocket(
          `ws://127.0.0.1:${addr.port}/_dmt/connect`,
          ["dmt.v1", "dmt.auth.good"],
          { handshakeTimeoutMs: 3_000 },
        );
        ws.addEventListener("open", () => {
          ws.send("dmt:ping");
          ws.send(new Uint8Array([9, 8, 7]));
        });
        ws.addEventListener("message", (ev) => {
          received.push(ev.data);
          if (received.length === 2) {
            ws.close(1000, "done");
            resolve();
          }
        });
        ws.addEventListener("error", (err) => reject(err));
      });

      expect(received[0]).toBe("dmt:pong");
      expect(Array.from(received[1] as Uint8Array)).toEqual([1, 2, 3]);

      // 2. Auth failure: HTTP 401 surfaces as WebSocketUpgradeError(401)
      const err = await new Promise<unknown>((resolve) => {
        const ws = new DirectNodeWebSocket(
          `ws://127.0.0.1:${addr.port}/_dmt/connect`,
          ["dmt.v1", "dmt.auth.bad"],
          { handshakeTimeoutMs: 3_000 },
        );
        ws.addEventListener("error", (e) => resolve(e));
      });
      expect(err).toBeInstanceOf(WebSocketUpgradeError);
      expect((err as WebSocketUpgradeError).statusCode).toBe(401);
    } finally {
      for (const s of openSockets) s.destroy();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
