import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TunnelManager } from "../../src/host/tunnel-manager.js";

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

  it("starts, redacts sidecar logs, serializes concurrent starts, and stops cleanly", async () => {
    const mgr = createManager("normal");
    const cfgRes = await mgr.updateConfig({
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
  });

  it("fails gracefully when Phase 3 libcfd engine binary is not installed", async () => {
    const mgr = createManager("normal");
    await mgr.updateConfig({
      engine: "libcfd",
      tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
      credentialsFile: credsFile,
      hostname: "magpie.ohmyai.de5.net",
      originUrl,
      metricsPort: 20253,
    });

    const res = await mgr.start();
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/libcfd/i);
    expect(res.snapshot.phase).toBe("error");
  });

  it("stops tunnel and removes entire private data directory on purgeAllData()", async () => {
    const mgr = createManager("normal");
    await mgr.updateConfig({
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
});
