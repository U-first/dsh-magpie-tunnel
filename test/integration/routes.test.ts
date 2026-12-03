import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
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
  let fakeDshHome: string;
  let magpieServer: http.Server;
  let magpieUrl: string;
  let apiServer: http.Server;
  let apiBaseUrl: string;
  let manager: TunnelManager;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "dmt-routes-"));
    credsFile = path.join(tmpDir, "creds.json");
    fakeDshHome = path.join(tmpDir, "fake-dsh");
    await mkdir(fakeDshHome, { recursive: true });
    await writeFile(
      path.join(fakeDshHome, ".env"),
      "MAGPIE_GATEWAY_KEY=sk-magpie-key-detectedfromenv9999\n",
      "utf8",
    );
    await writeFile(
      credsFile,
      JSON.stringify({ TunnelID: "t-1", TunnelSecret: "s-1", AccountTag: "a-1" }),
      "utf8",
    );

    magpieServer = http.createServer((req, res) => {
      const proxied = Boolean(req.headers["x-forwarded-for"]);
      if (req.headers.authorization === "Bearer sk-magpie-key-detectedfromenv9999") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "m1" }] }));
        return;
      }
      res.writeHead(proxied ? 401 : 200);
      res.end();
    });
    await new Promise<void>((r) => magpieServer.listen(0, "127.0.0.1", () => r()));
    const mAddr = magpieServer.address() as { port: number };
    magpieUrl = `http://127.0.0.1:${mAddr.port}`;

    const dataDir = path.join(tmpDir, "data");
    manager = new TunnelManager({
      dataDir,
      magpieKeyDetectOptions: {
        dshHomeDir: fakeDshHome,
        env: {},
      },
      workerDeployerOptions: {
        workerSource: "export class TunnelDurableObject {}; export default { fetch() {} };",
        generateSecret: () => "deployed_worker_secret_never_leaked_42",
        fetchImpl: async (input, init) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          const mk = (body: unknown, status = 200) =>
            new Response(JSON.stringify(body), {
              status,
              headers: { "content-type": "application/json" },
            });
          if (url.endsWith("/accounts?per_page=50")) {
            return mk({ success: true, result: [{ id: "acc-route", name: "Route Test" }] });
          }
          if (url.endsWith("/accounts/acc-route/workers/scripts/dsh-magpie-tunnel/settings")) {
            return mk({ success: false }, 404);
          }
          if (method === "PUT" && url.endsWith("/accounts/acc-route/workers/scripts/dsh-magpie-tunnel")) {
            return mk({ success: true, result: { id: "dsh-magpie-tunnel" } });
          }
          if (method === "GET" && url.endsWith("/accounts/acc-route/workers/subdomain")) {
            return mk({ success: true, result: { subdomain: "route-test" } });
          }
          if (method === "POST" && url.endsWith("/accounts/acc-route/workers/scripts/dsh-magpie-tunnel/subdomain")) {
            return mk({ success: true, result: { enabled: true } });
          }
          if (url === "https://dsh-magpie-tunnel.route-test.workers.dev/_dmt/health") {
            return mk({ ok: true, protocol: 1, connected: false, activeStreams: 0 });
          }
          return mk({ success: false }, 404);
        },
      },
      wizardOptions: {
        systemCertPath: path.join(tmpDir, "no-system-cert.pem"),
        execCommand: async (_bin, args) => {
          if (args.includes("create")) {
            const credIdx = args.indexOf("--credentials-file");
            await writeFile(
              args[credIdx + 1]!,
              JSON.stringify({
                AccountTag: "acc",
                TunnelID: "aaaa1111-bbbb-2222-cccc-333333333333",
                TunnelSecret: "secret==",
              }),
              "utf8",
            );
            return {
              code: 0,
              stdout: JSON.stringify({ id: "aaaa1111-bbbb-2222-cccc-333333333333" }),
              stderr: "",
            };
          }
          if (args.includes("route")) {
            return { code: 0, stdout: "", stderr: "Added CNAME record" };
          }
          return { code: 1, stdout: "", stderr: "unknown" };
        },
      },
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

  it("blocks unauthenticated GET and POST routes and allows authenticated GET /state", async () => {
    for (const ep of ["/state", "/config", "/logs"]) {
      const unauthGet = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel${ep}`);
      expect(unauthGet.status, `GET ${ep} must require host admission`).toBe(401);
    }

    const stateRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/state`, {
      headers: { cookie: "dsh_session=signed-ok" },
    });
    expect(stateRes.status).toBe(200);
    const stateJson = (await stateRes.json()) as {
      cookieGateEnforced: boolean;
      snapshot: { phase: string; tunnelMode: string; hasMagpieApiKey: boolean };
    };
    expect(stateJson.cookieGateEnforced).toBe(true);
    expect(stateJson.snapshot.phase).toBe("stopped");
    expect(stateJson.snapshot.tunnelMode).toBe("named");
    expect(stateJson.snapshot.hasMagpieApiKey).toBe(false);

    // All mutating or secret-revealing POSTs must be blocked without session cookie
    for (const ep of [
      "/start",
      "/config",
      "/magpie-key/detect",
      "/magpie-key/reveal",
      "/cloudflare/login/start",
      "/cloudflare/provision",
      "/worker/inspect",
      "/worker/deploy",
      "/verify-public",
    ]) {
      const res = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel${ep}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      expect(res.status).toBe(401);
    }
  });

  it("supports Magpie key detect/mask/reveal and Cloudflare hosted domain provisioning", async () => {
    const authHeaders = {
      cookie: "dsh_session=signed-ok",
      "content-type": "application/json",
    };

    // 1. Auto-detect Magpie API key from local DSH .env
    const detectRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/magpie-key/detect`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(detectRes.status).toBe(200);
    const detectJson = (await detectRes.json()) as {
      ok: boolean;
      config: { magpieApiKey: string };
      snapshot: { hasMagpieApiKey: boolean; magpieApiKeyPreview: string | null };
    };
    expect(detectJson.ok).toBe(true);
    expect(detectJson.config.magpieApiKey).toBe(""); // Never leaked in config object!
    expect(detectJson.snapshot.hasMagpieApiKey).toBe(true);
    expect(detectJson.snapshot.magpieApiKeyPreview).toMatch(/9999$/);

    // 2. Authenticated reveal endpoint returns exact saved key for clipboard copy
    const revealRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/magpie-key/reveal`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(revealRes.status).toBe(200);
    const revealJson = (await revealRes.json()) as { ok: boolean; magpieApiKey: string };
    expect(revealJson.ok).toBe(true);
    expect(revealJson.magpieApiKey).toBe("sk-magpie-key-detectedfromenv9999");

    // 3. Provision Cloudflare hosted domain (with plugin cert present)
    await mkdir(path.dirname(manager.configStore.paths.pluginOriginCertPath), { recursive: true });
    await writeFile(manager.configStore.paths.pluginOriginCertPath, "MOCK-CERT", "utf8");

    const provRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/cloudflare/provision`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ hostname: "magpie.newuser.dev" }),
    });
    expect(provRes.status).toBe(200);
    const provJson = (await provRes.json()) as {
      ok: boolean;
      config: { tunnelMode: string; hostname: string; tunnelId: string; credentialsFile: string };
      snapshot: { publicUrl: string };
    };
    expect(provJson.ok).toBe(true);
    expect(provJson.config.tunnelMode).toBe("named");
    expect(provJson.config.hostname).toBe("magpie.newuser.dev");
    expect(provJson.config.tunnelId).toBe("aaaa1111-bbbb-2222-cccc-333333333333");
    expect(provJson.snapshot.publicUrl).toBe("https://magpie.newuser.dev");

    // 4. One-click zero-binary Worker deploy switches engine to worker-ws and masks workerSecret
    const deployRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/worker/deploy`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ apiToken: "one-shot-cf-token-xyz" }),
    });
    expect(deployRes.status).toBe(200);
    const deployJson = (await deployRes.json()) as {
      ok: boolean;
      workerDeploy: { ok: boolean; workerUrl: string; routeKind: string; healthVerified: boolean };
      config: { engine: string; workerUrl: string; hostname: string; workerSecret: string };
      snapshot: { engineId: string; hasWorkerSecret: boolean; publicUrl: string };
    };
    expect(deployJson.ok).toBe(true);
    expect(deployJson.workerDeploy.routeKind).toBe("workers-dev");
    expect(deployJson.workerDeploy.healthVerified).toBe(true);
    expect(deployJson.config.engine).toBe("worker-ws");
    expect(deployJson.config.workerUrl).toBe("https://dsh-magpie-tunnel.route-test.workers.dev");
    expect(deployJson.config.workerSecret).toBe("");
    expect(deployJson.snapshot.engineId).toBe("worker-ws");
    expect(deployJson.snapshot.hasWorkerSecret).toBe(true);
    expect(deployJson.snapshot.publicUrl).toBe("https://dsh-magpie-tunnel.route-test.workers.dev");
  });

  it("allows authenticated GUI cookie to save config, mask secrets, start, and stop", async () => {
    const authHeaders = {
      cookie: "dsh_session=signed-ok",
      "content-type": "application/json",
    };

    const cfgRes = await fetch(`${apiBaseUrl}/dsh-magpie-tunnel/config`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        engine: "cloudflared",
        tunnelMode: "named",
        tunnelId: "t-1",
        credentialsFile: credsFile,
        hostname: "magpie.ohmyai.de5.net",
        originUrl: magpieUrl,
        metricsPort: 20255,
        readyTimeoutMs: 5_000,
        tunnelToken: "secret-token-never-returned",
        magpieApiKey: "sk-magpie-key-detectedfromenv9999",
      }),
    });
    expect(cfgRes.status).toBe(200);
    const cfgJson = (await cfgRes.json()) as {
      ok: boolean;
      config: { tunnelToken: string; magpieApiKey: string };
      snapshot: { hasTunnelToken: boolean; hasMagpieApiKey: boolean };
    };
    expect(cfgJson.ok).toBe(true);
    expect(cfgJson.config.tunnelToken).toBe("");
    expect(cfgJson.config.magpieApiKey).toBe("");
    expect(cfgJson.snapshot.hasTunnelToken).toBe(true);
    expect(cfgJson.snapshot.hasMagpieApiKey).toBe(true);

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

  it("fails closed on all GET and POST routes when connection service is unavailable", async () => {
    const noAuthRoutes = new Map<
      string,
      (req: http.IncomingMessage, res: http.ServerResponse) => void | Promise<void>
    >();
    const noAuthScope: CordisScopeLike = {
      webServer: {
        protocol: "http:",
        register(route) {
          noAuthRoutes.set(route.path, route.handler);
          return () => noAuthRoutes.delete(route.path);
        },
      },
      get() {
        return undefined;
      },
    };
    registerTunnelRoutes(noAuthScope, manager);

    const noAuthServer = http.createServer((req, res) => {
      const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
      const handler = noAuthRoutes.get(pathname);
      if (!handler) {
        res.writeHead(404);
        res.end();
        return;
      }
      void handler(req, res);
    });
    await new Promise<void>((r) => noAuthServer.listen(0, "127.0.0.1", () => r()));
    const addr = noAuthServer.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      for (const ep of ["/state", "/config", "/logs"]) {
        const res = await fetch(`${baseUrl}/dsh-magpie-tunnel${ep}`);
        expect(res.status, `GET ${ep} must fail closed with 401`).toBe(401);
      }

      const mutatingEndpoints = [
        "/config",
        "/start",
        "/stop",
        "/preflight",
        "/verify-public",
        "/cloudflare/login/start",
        "/cloudflare/login/cancel",
        "/cloudflare/logout",
        "/cloudflare/provision",
        "/worker/inspect",
        "/worker/deploy",
        "/magpie-key/detect",
        "/magpie-key/reveal",
        "/import-local",
        "/binary/install",
        "/binary/cancel",
        "/purge",
      ];
      for (const ep of mutatingEndpoints) {
        const res = await fetch(`${baseUrl}/dsh-magpie-tunnel${ep}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        });
        expect(res.status, `POST ${ep} must fail closed with 401`).toBe(401);
      }
    } finally {
      await new Promise<void>((r) => noAuthServer.close(() => r()));
    }
  });

  it("enforces connection.admit and connection.requestRejection across GET and POST routes", async () => {
    const runWithConnection = async (
      connection: NonNullable<CordisScopeLike["connection"]>,
      fn: (baseUrl: string) => Promise<void>,
    ) => {
      const routes = new Map<
        string,
        (req: http.IncomingMessage, res: http.ServerResponse) => void | Promise<void>
      >();
      registerTunnelRoutes(
        {
          webServer: {
            protocol: "http:",
            register(route) {
              routes.set(route.path, route.handler);
              return () => routes.delete(route.path);
            },
          },
          connection,
        },
        manager,
      );
      const server = http.createServer((req, res) => {
        const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
        const handler = routes.get(pathname);
        if (!handler) {
          res.writeHead(404);
          res.end();
          return;
        }
        void handler(req, res);
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
      const addr = server.address() as { port: number };
      try {
        await fn(`http://127.0.0.1:${addr.port}`);
      } finally {
        await new Promise<void>((r) => server.close(() => r()));
      }
    };

    await runWithConnection(
      {
        admit(req) {
          if (req.headers["sec-fetch-site"] === "cross-site") return { rejection: 403 };
          if (req.headers.cookie === "dsh_admit=ok") return { peer: { principal: { kind: "owner" } } };
          return { rejection: 401 };
        },
      },
      async (baseUrl) => {
        const cross = await fetch(`${baseUrl}/dsh-magpie-tunnel/state`, {
          headers: { "sec-fetch-site": "cross-site" },
        });
        expect(cross.status).toBe(403);

        const unauth = await fetch(`${baseUrl}/dsh-magpie-tunnel/state`);
        expect(unauth.status).toBe(401);

        const ok = await fetch(`${baseUrl}/dsh-magpie-tunnel/state`, {
          headers: { cookie: "dsh_admit=ok" },
        });
        expect(ok.status).toBe(200);
        const body = (await ok.json()) as { cookieGateEnforced: boolean };
        expect(body.cookieGateEnforced).toBe(true);
      },
    );

    await runWithConnection(
      {
        requestRejection(req) {
          if (req.headers["sec-fetch-site"] === "cross-site") return 403;
          if (req.headers.cookie === "dsh_legacy=ok") return undefined;
          return 401;
        },
      },
      async (baseUrl) => {
        const cross = await fetch(`${baseUrl}/dsh-magpie-tunnel/logs`, {
          headers: { "sec-fetch-site": "cross-site" },
        });
        expect(cross.status).toBe(403);

        const ok = await fetch(`${baseUrl}/dsh-magpie-tunnel/logs`, {
          headers: { cookie: "dsh_legacy=ok" },
        });
        expect(ok.status).toBe(200);
      },
    );
  });

  it("prefers ctx.get('connection') so an un-injected Cordis .connection getter cannot throw 400", async () => {
    const routes = new Map<
      string,
      (req: http.IncomingMessage, res: http.ServerResponse) => void | Promise<void>
    >();
    const cordisLikeScope: CordisScopeLike = {
      webServer: {
        protocol: "http:",
        register(route) {
          routes.set(route.path, route.handler);
          return () => routes.delete(route.path);
        },
      },
      get(name: string) {
        if (name === "connection") {
          return {
            admit(req: http.IncomingMessage) {
              if (req.headers.cookie === "dsh_ok=1") {
                return { peer: { principal: { kind: "owner" } } };
              }
              return { rejection: 401 };
            },
          };
        }
        return undefined;
      },
      get connection(): never {
        throw new Error("Service connection is not injected");
      },
    };

    registerTunnelRoutes(cordisLikeScope, manager, cordisLikeScope);
    const server = http.createServer((req, res) => {
      const pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
      const handler = routes.get(pathname);
      if (!handler) {
        res.writeHead(404);
        res.end();
        return;
      }
      void handler(req, res);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    try {
      const unauth = await fetch(`${baseUrl}/dsh-magpie-tunnel/state`);
      expect(unauth.status).toBe(401);

      const ok = await fetch(`${baseUrl}/dsh-magpie-tunnel/state`, {
        headers: { cookie: "dsh_ok=1" },
      });
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { cookieGateEnforced: boolean };
      expect(body.cookieGateEnforced).toBe(true);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
