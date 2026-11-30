import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  importLocalCloudflaredConfig,
  parseCloudflaredYaml,
} from "../../src/host/local-import.js";

describe("local ~/.cloudflared config importer", () => {
  let tmpHome: string;

  beforeEach(async () => {
    tmpHome = await mkdtemp(path.join(os.tmpdir(), "dmt-import-"));
  });

  afterEach(async () => {
    await rm(tmpHome, { recursive: true, force: true });
  });

  it("parses Windows cloudflared config.yml accurately", () => {
    const yaml = `
# Sample named tunnel
tunnel: 87aabbd3-b2bb-4978-a966-a7f91ecd8e64
credentials-file: C:\\Users\\28051\\.cloudflared\\87aabbd3-b2bb-4978-a966-a7f91ecd8e64.json
protocol: http2

ingress:
  - hostname: magpie.ohmyai.de5.net
    service: http://127.0.0.1:3425
  - service: http_status:404
`;
    const parsed = parseCloudflaredYaml(yaml);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.detected).toEqual({
      tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
      credentialsFile:
        "C:\\Users\\28051\\.cloudflared\\87aabbd3-b2bb-4978-a966-a7f91ecd8e64.json",
      protocol: "http2",
      hostname: "magpie.ohmyai.de5.net",
      originUrl: "http://127.0.0.1:3425",
    });
  });

  it("discovers ~/.cloudflared/config.yml and sets tunnelMode='named'", async () => {
    const cfDir = path.join(tmpHome, ".cloudflared");
    await mkdir(cfDir, { recursive: true });
    const credsPath = path.join(cfDir, "11111111-2222-3333-4444-555555555555.json");
    await writeFile(
      credsPath,
      JSON.stringify({ TunnelID: "11111111-2222-3333-4444-555555555555", TunnelSecret: "abc" }),
      "utf8",
    );
    await writeFile(
      path.join(cfDir, "config.yml"),
      [
        "tunnel: 11111111-2222-3333-4444-555555555555",
        "protocol: http2",
        "ingress:",
        "  - hostname: api.example.dev",
        "    service: http://127.0.0.1:3425",
        "  - service: http_status:404",
      ].join("\n"),
      "utf8",
    );

    const res = await importLocalCloudflaredConfig({ homeDir: tmpHome });
    expect(res.found).toBe(true);
    expect(res.detected.tunnelMode).toBe("named");
    expect(res.detected.tunnelId).toBe("11111111-2222-3333-4444-555555555555");
    expect(res.detected.credentialsFile).toBe(credsPath);
    expect(res.detected.hostname).toBe("api.example.dev");
    expect(res.detected.originUrl).toBe("http://127.0.0.1:3425");
  });

  it("falls back to credential JSON scan when config.yml is absent", async () => {
    const cfDir = path.join(tmpHome, ".cloudflared");
    await mkdir(cfDir, { recursive: true });
    const credsPath = path.join(cfDir, "abc-tunnel.json");
    await writeFile(
      credsPath,
      JSON.stringify({ TunnelID: "abc-tunnel", TunnelSecret: "secret-xyz" }),
      "utf8",
    );

    const res = await importLocalCloudflaredConfig({ homeDir: tmpHome });
    expect(res.found).toBe(true);
    expect(res.detected.tunnelMode).toBe("named");
    expect(res.detected.tunnelId).toBe("abc-tunnel");
    expect(res.detected.credentialsFile).toBe(credsPath);
    expect(res.warnings.length).toBeGreaterThan(0);
  });
});
