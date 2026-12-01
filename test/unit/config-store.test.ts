import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfigStore } from "../../src/host/config-store.js";

describe("ConfigStore defaults and legacy migration", () => {
  let tmpDataDir: string;

  beforeEach(async () => {
    tmpDataDir = await mkdtemp(path.join(os.tmpdir(), "dmt-cfgstore-"));
  });

  afterEach(async () => {
    await rm(tmpDataDir, { recursive: true, force: true });
  });

  it("defaults brand-new installs to zero-binary worker-ws engine with named mode", async () => {
    const store = new ConfigStore(tmpDataDir);
    const cfg = await store.load();
    expect(cfg.engine).toBe("worker-ws");
    expect(cfg.tunnelMode).toBe("named");
    expect(cfg.autoInstallBinary).toBe(true);
    expect(cfg.originUrl).toBe("http://127.0.0.1:3425");
  });

  it("auto-migrates legacy v0.1-v0.3 cloudflared configs without explicit engine to cloudflared", async () => {
    await mkdir(tmpDataDir, { recursive: true });
    await writeFile(
      path.join(tmpDataDir, "config.json"),
      JSON.stringify({
        tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
        credentialsFile: "C:\\Users\\demo\\.cloudflared\\87aabbd3.json",
        hostname: "magpie.ohmyai.de5.net",
        originUrl: "http://127.0.0.1:3425",
      }),
      "utf8",
    );

    const store = new ConfigStore(tmpDataDir);
    const cfg = await store.load();
    expect(cfg.engine).toBe("cloudflared");
    expect(cfg.tunnelMode).toBe("named");
    expect(cfg.hostname).toBe("magpie.ohmyai.de5.net");
  });

  it("auto-migrates legacy v0.1.0 named tunnel configs to tunnelMode='named'", async () => {
    await mkdir(tmpDataDir, { recursive: true });
    await writeFile(
      path.join(tmpDataDir, "config.json"),
      JSON.stringify({
        engine: "cloudflared",
        tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
        credentialsFile: "C:\\Users\\demo\\.cloudflared\\87aabbd3.json",
        hostname: "magpie.ohmyai.de5.net",
        originUrl: "http://127.0.0.1:3425",
        protocol: "http2",
      }),
      "utf8",
    );

    const store = new ConfigStore(tmpDataDir);
    const cfg = await store.load();
    expect(cfg.tunnelMode).toBe("named");
    expect(cfg.hostname).toBe("magpie.ohmyai.de5.net");
    expect(cfg.tunnelId).toBe("87aabbd3-b2bb-4978-a966-a7f91ecd8e64");
    expect(cfg.autoInstallBinary).toBe(true);
  });

  it("auto-migrates deprecated quick mode persisted configs to tunnelMode='named'", async () => {
    await mkdir(tmpDataDir, { recursive: true });
    await writeFile(
      path.join(tmpDataDir, "config.json"),
      JSON.stringify({
        tunnelMode: "quick",
        engine: "cloudflared",
        originUrl: "http://127.0.0.1:3425",
        protocol: "http2",
      }),
      "utf8",
    );

    const store = new ConfigStore(tmpDataDir);
    const cfg = await store.load();
    expect(cfg.tunnelMode).toBe("named");
    expect(cfg.originUrl).toBe("http://127.0.0.1:3425");
  });

  it("auto-migrates deprecated libcfd engine persisted configs to cloudflared", async () => {
    await mkdir(tmpDataDir, { recursive: true });
    await writeFile(
      path.join(tmpDataDir, "config.json"),
      JSON.stringify({
        tunnelMode: "named",
        engine: "libcfd",
        originUrl: "http://127.0.0.1:3425",
      }),
      "utf8",
    );

    const store = new ConfigStore(tmpDataDir);
    const cfg = await store.load();
    expect(cfg.engine).toBe("cloudflared");
  });
});
