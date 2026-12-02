import { createHash } from "node:crypto";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CloudflaredSidecarEngine } from "../../src/host/engines/cloudflared/engine.js";
import type { TunnelEngine } from "../../src/host/engines/types.js";
import { TunnelManager } from "../../src/host/tunnel-manager.js";
import { cloneConfigForDisplay } from "../../src/shared/redact.js";
import type { TunnelEngineId } from "../../src/shared/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FAKE_SCRIPT = path.join(__dirname, "fixtures", "fake-cloudflared.mjs");

function startMockMagpie(): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === "/v1/models") {
        const proxied = Boolean(req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"]);
        res.writeHead(proxied ? 401 : 200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: !proxied }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        resolve({ server, url: `http://127.0.0.1:${addr.port}` });
      }
    });
  });
}

describe("TunnelManager full lifecycle integration", () => {
  let tmpDataDir: string;
  let credsFile: string;
  let mockServer: http.Server;
  let originUrl: string;
  const activeManagers: TunnelManager[] = [];

  beforeEach(async () => {
    tmpDataDir = await mkdtemp(path.join(os.tmpdir(), "dmt-mgr-"));
    credsFile = path.join(tmpDataDir, "creds.json");
    await writeFile(
      credsFile,
      JSON.stringify({
        AccountTag: "acc",
        TunnelID: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
        TunnelSecret: "secret-value",
      }),
      "utf8",
    );
    const mock = await startMockMagpie();
    mockServer = mock.server;
    originUrl = mock.url;
  });

  afterEach(async () => {
    for (const mgr of activeManagers.splice(0)) {
      await mgr.dispose().catch(() => {});
    }
    await new Promise<void>((r) => mockServer.close(() => r()));
    await rm(tmpDataDir, { recursive: true, force: true });
  });

  function createManager(fakeMode = "normal"): TunnelManager {
    const mgr = new TunnelManager({
      dataDir: path.join(tmpDataDir, "plugin-data"),
      engineOptions: {
        cloudflared: {
          commandOverride: {
            command: process.execPath,
            prefixArgs: [FAKE_SCRIPT],
            env: { FAKE_MODE: fakeMode },
          },
          readyPollIntervalMs: 80,
        },
      },
    });
    activeManagers.push(mgr);
    return mgr;
  }

  it("defaults brand-new installs to zero-binary worker-ws with zero binary downloads on bootstrapOnLoad()", async () => {
    const mgr = createManager("normal");
    await mgr.bootstrapOnLoad();

    const snap = await mgr.getSnapshot({ refreshBinary: true });
    expect(snap.phase).toBe("stopped");
    expect(snap.engineId).toBe("worker-ws");
    expect(snap.binaryInfo?.source).toBe("builtin");
    expect(snap.downloadProgress.state).toBe("idle");

    await mgr.updateConfig({ originUrl, readyTimeoutMs: 5_000 });
    const startRes = await mgr.start();
    expect(startRes.ok).toBe(false);
    expect(startRes.snapshot.phase).toBe("error");
    expect(startRes.error).toMatch(/1-Click Edge Worker Deploy Wizard/i);
  });

  it("fails fast with actionable wizard guidance when cloudflared is started unconfigured on a fresh PC", async () => {
    const mgr = createManager("normal");
    await mgr.updateConfig({
      engine: "cloudflared",
      originUrl,
      metricsPort: 20250,
      readyTimeoutMs: 5_000,
    });

    const startRes = await mgr.start();
    expect(startRes.ok).toBe(false);
    expect(startRes.snapshot.phase).toBe("error");
    expect(startRes.snapshot.tunnelMode).toBe("named");
    expect(startRes.error).toMatch(/Missing required tunnel configuration/i);
    expect(startRes.error).toMatch(/Cloudflare Domain Wizard/i);
  });

  it("surfaces redacted stderr error detail when cloudflared exits prematurely during startup", async () => {
    const mgr = createManager("crash_early");
    await mgr.updateConfig({
      engine: "cloudflared",
      tunnelMode: "named",
      tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
      credentialsFile: credsFile,
      hostname: "magpie.ohmyai.de5.net",
      originUrl,
      metricsPort: 20254,
      readyTimeoutMs: 5_000,
    });

    const startRes = await mgr.start();
    expect(startRes.ok).toBe(false);
    expect(startRes.snapshot.phase).toBe("error");
    expect(startRes.error).toContain("ERR simulated startup failure with sk-magpie-key-[REDACTED]");
    expect(startRes.error).not.toContain("earlyLeak123");
    expect(startRes.snapshot.lastError).toContain("ERR simulated startup failure with sk-magpie-key-[REDACTED]");
  });

  it("auto-provisions managed binary when missing on a fresh PC and starts seamlessly", async () => {
    const payload = Buffer.from("fake-managed-cloudflared-binary-v2026");
    const sha256 = createHash("sha256").update(payload).digest("hex");
    const assetName = "cloudflared-windows-amd64.exe";
    let downloadHits = 0;

    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("api.github.com")) {
        return new Response(
          JSON.stringify({
            tag_name: "2026.11.2",
            body: `${assetName}: ${sha256}`,
            assets: [
              {
                name: assetName,
                browser_download_url: "https://example.invalid/cloudflared.exe",
                size: payload.byteLength,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      downloadHits += 1;
      return new Response(payload, {
        status: 200,
        headers: { "content-length": String(payload.byteLength) },
      });
    };

    const freshDataDir = path.join(tmpDataDir, "fresh-pc-data");
    const engine = new CloudflaredSidecarEngine({
      binDir: path.join(freshDataDir, "bin"),
      runtimeDir: path.join(freshDataDir, "runtime"),
      binaryManagerOptions: {
        platform: "win32",
        arch: "x64",
        fetchImpl: fakeFetch,
        systemFinder: async () => null,
        versionProber: async () => "2026.11.2",
      },
      commandOverride: {
        command: process.execPath,
        prefixArgs: [FAKE_SCRIPT],
        env: { FAKE_MODE: "normal" },
      },
      readyPollIntervalMs: 80,
    });
    engine.inspectBinary = (cfg) => engine.binaryManager.inspect(cfg);

    const mgr = new TunnelManager({
      dataDir: freshDataDir,
      engines: new Map<TunnelEngineId, TunnelEngine>([["cloudflared", engine]]),
    });
    activeManagers.push(mgr);

    await mgr.updateConfig({
      engine: "cloudflared",
      tunnelMode: "named",
      tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
      credentialsFile: credsFile,
      hostname: "magpie.ohmyai.de5.net",
      originUrl,
      metricsPort: 20256,
      readyTimeoutMs: 5_000,
      autoInstallBinary: true,
    });

    const before = await mgr.getSnapshot({ refreshBinary: true });
    expect(before.binaryInfo?.source).toBe("missing");

    const startRes = await mgr.start();
    expect(downloadHits).toBe(1);
    expect(startRes.ok).toBe(true);
    expect(startRes.snapshot.phase).toBe("running");
    expect(startRes.snapshot.publicUrl).toBe("https://magpie.ohmyai.de5.net");
    expect(startRes.snapshot.binaryInfo?.source).toBe("managed");
    expect(startRes.snapshot.binaryInfo?.version).toBe("2026.11.2");
  });

  it("auto-installs managed binary immediately on plugin load via bootstrapOnLoad() and deduplicates concurrent installs", async () => {
    const payload = Buffer.from("fake-bootstrap-cloudflared-binary-v2026");
    const sha256 = createHash("sha256").update(payload).digest("hex");
    const assetName = "cloudflared-windows-amd64.exe";
    let downloadHits = 0;

    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("api.github.com")) {
        return new Response(
          JSON.stringify({
            tag_name: "2026.11.2",
            body: `${assetName}: ${sha256}`,
            assets: [
              {
                name: assetName,
                browser_download_url: "https://example.invalid/cloudflared.exe",
                size: payload.byteLength,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      downloadHits += 1;
      await new Promise((r) => setTimeout(r, 80));
      return new Response(payload, {
        status: 200,
        headers: { "content-length": String(payload.byteLength) },
      });
    };

    const freshDataDir = path.join(tmpDataDir, "bootstrap-pc-data");
    const engine = new CloudflaredSidecarEngine({
      binDir: path.join(freshDataDir, "bin"),
      runtimeDir: path.join(freshDataDir, "runtime"),
      binaryManagerOptions: {
        platform: "win32",
        arch: "x64",
        fetchImpl: fakeFetch,
        systemFinder: async () => null,
        versionProber: async () => "2026.11.2",
      },
      commandOverride: {
        command: process.execPath,
        prefixArgs: [FAKE_SCRIPT],
        env: { FAKE_MODE: "normal" },
      },
      readyPollIntervalMs: 80,
    });
    engine.inspectBinary = (cfg) => engine.binaryManager.inspect(cfg);

    const mgr = new TunnelManager({
      dataDir: freshDataDir,
      engines: new Map<TunnelEngineId, TunnelEngine>([["cloudflared", engine]]),
    });
    activeManagers.push(mgr);

    await mgr.updateConfig({ engine: "cloudflared" });

    // Even with zero user config and autoStart=false, bootstrapOnLoad() fetches the cloudflared kernel
    // and deduplicates with any concurrent installManagedBinary() call.
    const [_, manualRes] = await Promise.all([mgr.bootstrapOnLoad(), mgr.installManagedBinary()]);
    expect(downloadHits).toBe(1);
    expect(manualRes.ok).toBe(true);

    const snap = await mgr.getSnapshot({ refreshBinary: true });
    expect(snap.phase).toBe("stopped");
    expect(snap.binaryInfo?.source).toBe("managed");
    expect(snap.binaryInfo?.version).toBe("2026.11.2");
    expect(snap.downloadProgress.state).toBe("done");
  });

  it("skips background binary auto-install on load when autoInstallBinary is disabled", async () => {
    let fetchHits = 0;
    const fakeFetch: typeof fetch = async () => {
      fetchHits += 1;
      return new Response("", { status: 500 });
    };

    const freshDataDir = path.join(tmpDataDir, "bootstrap-disabled-data");
    const engine = new CloudflaredSidecarEngine({
      binDir: path.join(freshDataDir, "bin"),
      runtimeDir: path.join(freshDataDir, "runtime"),
      binaryManagerOptions: {
        platform: "win32",
        arch: "x64",
        fetchImpl: fakeFetch,
        systemFinder: async () => null,
        versionProber: async () => null,
      },
    });
    engine.inspectBinary = (cfg) => engine.binaryManager.inspect(cfg);

    const mgr = new TunnelManager({
      dataDir: freshDataDir,
      engines: new Map<TunnelEngineId, TunnelEngine>([["cloudflared", engine]]),
    });
    activeManagers.push(mgr);

    await mgr.updateConfig({ engine: "cloudflared", autoInstallBinary: false });
    await mgr.bootstrapOnLoad();

    expect(fetchHits).toBe(0);
    const snap = await mgr.getSnapshot({ refreshBinary: true });
    expect(snap.binaryInfo?.source).toBe("missing");
  });

  it("starts Token Tunnel via TUNNEL_TOKEN env var and masks/redacts the secret everywhere", async () => {
    const mgr = createManager("normal");
    const secretToken = "eyJhIjoiMTIzNDU2Nzg5MCIsInQiOiJhYmNkZWZnaGlqa2xtbm9wIiwicyI6InNlY3JldF92YWx1ZSJ9";
    await mgr.updateConfig({
      engine: "cloudflared",
      tunnelMode: "token",
      tunnelToken: secretToken,
      hostname: "magpie.ohmyai.de5.net",
      originUrl,
      metricsPort: 20257,
      readyTimeoutMs: 5_000,
    });

    const startRes = await mgr.start();
    expect(startRes.ok).toBe(true);
    expect(startRes.snapshot.phase).toBe("running");
    expect(startRes.snapshot.tunnelMode).toBe("token");
    expect(startRes.snapshot.hasTunnelToken).toBe(true);
    expect(startRes.snapshot.publicUrl).toBe("https://magpie.ohmyai.de5.net");

    // Token must be masked in display config and redacted from logs
    expect(cloneConfigForDisplay(await mgr.getConfig()).tunnelToken).toBe("");
    const logs = mgr.getLogs().entries.map((e) => e.message).join("\n");
    expect(logs).not.toContain(secretToken);
    expect(logs).toContain("TUNNEL_TOKEN=[REDACTED]");
  });

  it("starts named mode, redacts sidecar logs, serializes concurrent starts, and stops cleanly", async () => {
    const mgr = createManager("normal");
    const cfgRes = await mgr.updateConfig({
      engine: "cloudflared",
      tunnelMode: "named",
      tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
      credentialsFile: credsFile,
      hostname: "magpie.ohmyai.de5.net",
      originUrl,
      metricsPort: 20251,
      protocol: "http2",
      readyTimeoutMs: 5_000,
    });
    expect(cfgRes.ok).toBe(true);

    // Concurrent rapid clicks must serialize cleanly without spawning duplicate processes
    const [r1, r2] = await Promise.all([mgr.start(), mgr.start()]);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r1.snapshot.phase).toBe("running");
    expect(r1.snapshot.pid).toBeTypeOf("number");
    expect(r2.snapshot.pid).toBe(r1.snapshot.pid);
    expect(r1.snapshot.publicUrl).toBe("https://magpie.ohmyai.de5.net");

    // Verify log redaction on sidecar stdout
    const logs = mgr.getLogs().entries.map((e) => e.message).join("\n");
    expect(logs).toContain("sk-magpie-key-[REDACTED]");
    expect(logs).not.toContain("shouldBeRedacted");

    // Stop cleanly
    const stopRes = await mgr.stop();
    expect(stopRes.ok).toBe(true);
    expect(stopRes.snapshot.phase).toBe("stopped");
    expect(stopRes.snapshot.pid).toBeNull();
  });

  it("transitions to error when sidecar crashes unexpectedly after becoming ready", async () => {
    const mgr = createManager("crash_later");
    await mgr.updateConfig({
      engine: "cloudflared",
      tunnelMode: "named",
      tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
      credentialsFile: credsFile,
      hostname: "magpie.ohmyai.de5.net",
      originUrl,
      metricsPort: 20252,
      readyTimeoutMs: 5_000,
    });

    const startRes = await mgr.start();
    expect(startRes.ok).toBe(true);

    await new Promise((r) => setTimeout(r, 700));
    const snap = await mgr.getSnapshot();
    expect(snap.phase).toBe("error");
    expect(snap.lastError).toMatch(/exited unexpectedly/i);
    expect(snap.lastError).toContain("ERR simulated unexpected sidecar crash");
  });

  it("fails gracefully in preflight when worker-ws engine is missing workerUrl or workerSecret", async () => {
    const mgr = createManager("normal");
    await mgr.updateConfig({
      engine: "worker-ws",
      originUrl,
      workerUrl: "",
      workerSecret: "",
    });

    const res = await mgr.start();
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/workerUrl|workerSecret/i);
    expect(res.snapshot.phase).toBe("error");
  });

  it("stops tunnel and removes entire private data directory on purgeAllData()", async () => {
    const mgr = createManager("normal");
    await mgr.updateConfig({
      engine: "cloudflared",
      tunnelMode: "named",
      tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
      credentialsFile: credsFile,
      hostname: "magpie.ohmyai.de5.net",
      originUrl,
      metricsPort: 20253,
    });
    const startRes = await mgr.start();
    expect(startRes.ok).toBe(true);

    const purgeRes = await mgr.purgeAllData();
    expect(purgeRes.ok).toBe(true);
    expect(purgeRes.snapshot.phase).toBe("stopped");
    expect(purgeRes.config.hostname).toBe("");

    await expect(access(mgr.configStore.paths.dataDir)).rejects.toThrow();
  });

  it("does not throw a TDZ ReferenceError if onUnexpectedExit fires synchronously during engine.start()", async () => {
    let capturedExit: ((code: number | null, signal: NodeJS.Signals | null, detail?: string) => void) | null = null;
    const fakeEngine: TunnelEngine = {
      id: "worker-ws",
      displayName: "Fake Worker WS",
      async inspectBinary() {
        return {
          engine: "worker-ws",
          resolvedPath: "builtin:worker-ws",
          source: "builtin",
          version: "1.0.0",
          managedPath: "",
          platformAsset: null,
        };
      },
      async start(ctx) {
        capturedExit = ctx.onUnexpectedExit;
        // Trigger onUnexpectedExit synchronously before start() resolves (regression test for P0-3 TDZ).
        ctx.onUnexpectedExit(1, null, "sync exit before handle assignment");
        return {
          engineId: "worker-ws",
          pid: null,
          metricsPort: null,
          stopping: false,
        };
      },
      async stop() {},
      async probeHealth() {
        return { ok: true, latencyMs: 1 };
      },
    };

    const mgr = new TunnelManager({
      dataDir: path.join(tmpDataDir, "plugin-data-tdz"),
      engines: new Map<TunnelEngineId, TunnelEngine>([["worker-ws", fakeEngine]]),
    });
    activeManagers.push(mgr);

    await mgr.updateConfig({
      engine: "worker-ws",
      originUrl,
      workerUrl: "https://magpie.example.com",
      workerSecret: "tdz-test-secret-0123456789",
    });

    const startRes = await mgr.start();
    expect(startRes.ok).toBe(true);
    expect(startRes.snapshot.phase).toBe("running");
    expect(capturedExit).toBeTypeOf("function");

    // After start() resolves, handleHolder.current is bound and unexpected exit transitions to error.
    capturedExit!(1, null, "post-start disconnect");
    const snap = await mgr.getSnapshot();
    expect(snap.phase).toBe("error");
    expect(snap.lastError).toContain("post-start disconnect");
  });
});
