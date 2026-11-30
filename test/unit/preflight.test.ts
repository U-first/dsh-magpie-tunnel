import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runPreflight } from "../../src/host/preflight.js";
import { DEFAULT_CONFIG } from "../../src/shared/defaults.js";
import type { TunnelConfig } from "../../src/shared/types.js";

function startMockOrigin(statusOnProxied: number): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === "/v1/models") {
        const hasProxyHeader = Boolean(req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"]);
        const status = hasProxyHeader ? statusOnProxied : 200;
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify({ status }));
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

describe("3-gate preflight safety checks", () => {
  let tmpDir: string;
  let credsFile: string;
  const servers: http.Server[] = [];

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "dmt-preflight-"));
    credsFile = path.join(tmpDir, "tunnel-creds.json");
    await writeFile(
      credsFile,
      JSON.stringify({
        AccountTag: "acc123",
        TunnelID: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
        TunnelSecret: "supersecretbase64==",
      }),
      "utf8",
    );
  });

  afterEach(async () => {
    for (const srv of servers.splice(0)) {
      await new Promise<void>((r) => srv.close(() => r()));
    }
    await rm(tmpDir, { recursive: true, force: true });
  });

  function makeConfig(originUrl: string, overrides: Partial<TunnelConfig> = {}): TunnelConfig {
    return {
      ...DEFAULT_CONFIG,
      tunnelMode: "named",
      tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
      credentialsFile: credsFile,
      hostname: "magpie.ohmyai.de5.net",
      originUrl,
      metricsPort: 20258,
      ...overrides,
    };
  }

  it("passes in named mode when local Magpie is alive and rejects unauthenticated proxied requests with 401", async () => {
    const { server, url } = await startMockOrigin(401);
    servers.push(server);

    const report = await runPreflight(makeConfig(url));
    expect(report.ok).toBe(true);
    expect(report.selectedMetricsPort).toBeGreaterThan(1023);
    expect(report.checks.find((c) => c.id === "origin_alive")?.status).toBe("pass");
    expect(report.checks.find((c) => c.id === "origin_auth_guard")?.status).toBe("pass");
    expect(report.checks.find((c) => c.id === "config_and_port")?.status).toBe("pass");
  });

  it("passes in zero-config quick mode with no credentials or hostname while still enforcing 401 guard", async () => {
    const { server, url } = await startMockOrigin(401);
    servers.push(server);

    const report = await runPreflight({
      ...DEFAULT_CONFIG,
      tunnelMode: "quick",
      originUrl: url,
      metricsPort: 20259,
    });
    expect(report.ok).toBe(true);
    expect(report.checks.find((c) => c.id === "origin_auth_guard")?.status).toBe("pass");
    expect(report.checks.find((c) => c.id === "config_and_port")?.status).toBe("pass");
  });

  it("validates token mode presence in Gate 3", async () => {
    const { server, url } = await startMockOrigin(401);
    servers.push(server);

    const missing = await runPreflight({
      ...DEFAULT_CONFIG,
      tunnelMode: "token",
      tunnelToken: "",
      originUrl: url,
      metricsPort: 20259,
    });
    expect(missing.ok).toBe(false);
    expect(missing.checks.find((c) => c.id === "config_and_port")?.status).toBe("fail");

    const ok = await runPreflight({
      ...DEFAULT_CONFIG,
      tunnelMode: "token",
      tunnelToken: "eyJhIjoiMSIsInQiOiIyIiwicyI6IjMifQ==",
      originUrl: url,
      metricsPort: 20259,
    });
    expect(ok.ok).toBe(true);
    expect(ok.checks.find((c) => c.id === "config_and_port")?.status).toBe("pass");
  });

  it("blocks startup when origin returns HTTP 200 to unauthenticated proxied request", async () => {
    const { server, url } = await startMockOrigin(200);
    servers.push(server);

    const report = await runPreflight(makeConfig(url, { allowInsecureOrigin: false }));
    expect(report.ok).toBe(false);
    const guard = report.checks.find((c) => c.id === "origin_auth_guard");
    expect(guard?.status).toBe("fail");
    expect(guard?.message).toMatch(/Security block/i);
  });

  it("warns instead of blocking when allowInsecureOrigin is explicitly enabled", async () => {
    const { server, url } = await startMockOrigin(200);
    servers.push(server);

    const report = await runPreflight(makeConfig(url, { allowInsecureOrigin: true }));
    expect(report.ok).toBe(true);
    expect(report.checks.find((c) => c.id === "origin_auth_guard")?.status).toBe("warn");
  });

  it("fails origin_alive and skips auth guard when origin is unreachable", async () => {
    const report = await runPreflight(makeConfig("http://127.0.0.1:1"), { timeoutMs: 500 });
    expect(report.ok).toBe(false);
    expect(report.checks.find((c) => c.id === "origin_alive")?.status).toBe("fail");
    expect(report.checks.find((c) => c.id === "origin_auth_guard")?.status).toBe("skip");
  });
});
