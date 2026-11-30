import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerTunnelRoutes, type CordisScopeLike } from "../../src/host/routes.js";
import { TunnelManager } from "../../src/host/tunnel-manager.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FAKE_SCRIPT = path.join(__dirname, "fixtures", "fake-cloudflared.mjs");

describe("HTTP API routes and browserAuth cookie guard", () => {
  let tmpDir: string;
  let credsFile: string;
  let magpieServer: http.Server;
  let magpieUrl: string;
  let apiServer: http.Server;
  let apiBaseUrl: string;
  let manager: TunnelManager;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "dmt-routes-"));
    credsFile = path.join(tmpDir, "creds.json");
    await writeFile(
      credsFile,
      JSON.stringify({ TunnelID: "t-1", TunnelSecret: "s-1", AccountTag: "a-1" }),
      "utf8",
    );

    magpieServer = http.createServer((req, res) => {
      const proxied = Boolean(req.headers["x-forwarded-for"]);
      res.writeHead(proxied ? 401 : 200);
      res.end();
    });
    await new Promise<void>((r) => magpieServer.listen(0, "127.0.0.1", () => r()));
    const mAddr = magpieServer.address() as { port: number };
    magpieUrl = `http://127.0.0.1:${mAddr.port}`;

    manager = new TunnelManager({
      dataDir: path.join(tmpDir, "data"),
      engineOptions: {
        cloudflared: {
          commandOverride: {
            command: process.execPath,
            prefixArgs: [FAKE_SCRIPT],
          },
          readyPollIntervalMs: 80,
        },
      },
    });

    const routeTable = new Map<
      string,
      (req: http.IncomingMessage, res: http.ServerResponse) => void | Promise<void>
    >();

    const mockScope: CordisScopeLike = {
      webServer: {
        protocol: "http:",
        register(route) {
          routeTable.set(route.path, route.handler);
          return () => routeTable.delete(route.path);
        },
      },
      get(serviceName) {
        if (serviceName === "connection") {
          return {
            browserAuth: {
              isAuthenticated(req: http.IncomingMessage) {
                return req.headers.cookie === "dsh_session=signed-ok";
              },
            },
          };
        }
        return undefined;
      },
    };

    registerTunnelRoutes(mockScope, manager);

    apiServer = http.createServer((req, res) => {
      const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
      const handler = routeTable.get(pathname);
      if (!handler) {
        res.writeHead(404);
        res.end();
        return;
      }
      void handler(req, res);
    });
    await new Promise<void>((r) => apiServer.listen(0, "127.0.0.1", () => r()));
    const aAddr = apiServer.address() as { port: number };
    apiBaseUrl = `http://127.0.0.1:${aAddr.port}`;
  });

  afterEach(async () => {
    await manager.dispose().catch(() => {});
    await new Promise<void>((r) => apiServer.close(() => r()));
    await new Promise<void>((r) => magpieServer.close(() => r()));
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("allows read-only GET /state and blocks unauthenticated POST mutations with 401", async () => {
    const stateRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/state`);
    expect(stateRes.status).toBe(200);
    const stateJson = (await stateRes.json()) as {
      cookieGateEnforced: boolean;
      snapshot: { phase: string; tunnelMode: string };
    };
    expect(stateJson.cookieGateEnforced).toBe(true);
    expect(stateJson.snapshot.phase).toBe("stopped");
    expect(stateJson.snapshot.tunnelMode).toBe("quick");

    // Unauthenticated POSTs must be blocked
    const unauthStart = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/start`, { method: "POST" });
    expect(unauthStart.status).toBe(401);

    const unauthCfg = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/config`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hostname: "evil.example.com" }),
    });
    expect(unauthCfg.status).toBe(401);
  });

  it("allows authenticated GUI cookie to save config, mask tunnelToken, start, and stop", async () => {
    const authHeaders = {
      cookie: "dsh_session=signed-ok",
      "content-type": "application/json",
    };

    const cfgRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/config`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        tunnelMode: "named",
        tunnelId: "t-1",
        credentialsFile: credsFile,
        hostname: "magpie.ohmyai.de5.net",
        originUrl: magpieUrl,
        metricsPort: 20255,
        readyTimeoutMs: 5_000,
        tunnelToken: "secret-token-never-returned",
      }),
    });
    expect(cfgRes.status).toBe(200);
    const cfgJson = (await cfgRes.json()) as {
      ok: boolean;
      config: { tunnelToken: string };
      snapshot: { hasTunnelToken: boolean };
    };
    expect(cfgJson.ok).toBe(true);
    expect(cfgJson.config.tunnelToken).toBe("");
    expect(cfgJson.snapshot.hasTunnelToken).toBe(true);

    const startRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/start`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(startRes.status).toBe(200);
    const startJson = (await startRes.json()) as { ok: boolean; snapshot: { phase: string } };
    expect(startJson.ok).toBe(true);
    expect(startJson.snapshot.phase).toBe("running");

    const stopRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/stop`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(stopRes.status).toBe(200);
    const stopJson = (await stopRes.json()) as { ok: boolean; snapshot: { phase: string } };
    expect(stopJson.ok).toBe(true);
    expect(stopJson.snapshot.phase).toBe("stopped");
  });
});
