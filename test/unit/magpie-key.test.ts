import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { detectLocalMagpieApiKey, verifyPublicEndpoint } from "../../src/host/magpie-key.js";

describe("Magpie API key detection and public endpoint verification", () => {
  let tmpDir: string;
  const servers: http.Server[] = [];

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "dmt-magpie-key-"));
  });

  afterEach(async () => {
    for (const s of servers.splice(0)) {
      await new Promise<void>((r) => s.close(() => r()));
    }
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("reads custom apiKeyEnv from settings.yaml and detects key from ~/.dsh/.env", async () => {
    await writeFile(
      path.join(tmpDir, "settings.yaml"),
      `magpie:\n  apiKeyEnv: CUSTOM_MAGPIE_TOKEN\n  baseURL: http://127.0.0.1:3425/v1\n`,
      "utf8",
    );
    await writeFile(
      path.join(tmpDir, ".env"),
      `CUSTOM_MAGPIE_TOKEN="sk-magpie-key-testvalue1234567890"\n`,
      "utf8",
    );

    const res = await detectLocalMagpieApiKey({ dshHomeDir: tmpDir, env: {} });
    expect(res.found).toBe(true);
    expect(res.key).toBe("sk-magpie-key-testvalue1234567890");
    expect(res.source).toContain(".env");
    expect(res.maskedPreview).toMatch(/^sk-mag••••7890$/);
  });

  it("falls back to ~/.dsh/openai-gateway/api-key when env and .env are absent", async () => {
    const gwDir = path.join(tmpDir, "openai-gateway");
    await mkdir(gwDir, { recursive: true });
    await writeFile(path.join(gwDir, "api-key"), "sk-magpie-key-fallbackkey9988\n", "utf8");

    const res = await detectLocalMagpieApiKey({ dshHomeDir: tmpDir, env: {} });
    expect(res.found).toBe(true);
    expect(res.key).toBe("sk-magpie-key-fallbackkey9988");
    expect(res.source).toBe("~/.dsh/openai-gateway/api-key");
  });

  it("verifies public endpoint rejects unauthenticated calls (401) and accepts valid Bearer key (200)", async () => {
    const server = http.createServer((req, res) => {
      if (req.url === "/v1/models") {
        if (req.headers.authorization === "Bearer sk-magpie-key-valid12345678") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ data: [{ id: "m1" }, { id: "m2" }] }));
          return;
        }
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    servers.push(server);
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const okRes = await verifyPublicEndpoint(baseUrl, "sk-magpie-key-valid12345678");
    expect(okRes.ok).toBe(true);
    expect(okRes.unauthBlocked).toBe(true);
    expect(okRes.authOk).toBe(true);
    expect(okRes.modelCount).toBe(2);

    const wrongKey = await verifyPublicEndpoint(baseUrl, "sk-magpie-key-wrong99999999");
    expect(wrongKey.ok).toBe(false);
    expect(wrongKey.unauthBlocked).toBe(true);
    expect(wrongKey.authStatus).toBe(401);
    expect(wrongKey.authOk).toBe(false);
  });
});
