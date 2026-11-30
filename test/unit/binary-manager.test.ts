import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CloudflaredBinaryManager,
  parseSha256FromReleaseBody,
  resolvePlatformAsset,
} from "../../src/host/engines/cloudflared/binary-manager.js";
import { DEFAULT_CONFIG } from "../../src/shared/defaults.js";
import type { DownloadProgress } from "../../src/shared/types.js";

describe("cloudflared binary manager (Phase 2 & 3)", () => {
  let tmpBinDir: string;

  beforeEach(async () => {
    tmpBinDir = await mkdtemp(path.join(os.tmpdir(), "dmt-bin-"));
  });

  afterEach(async () => {
    await rm(tmpBinDir, { recursive: true, force: true });
  });

  it("maps OS/arch pairs to official release assets", () => {
    expect(resolvePlatformAsset("win32", "x64")?.assetName).toBe("cloudflared-windows-amd64.exe");
    expect(resolvePlatformAsset("darwin", "arm64")?.assetName).toBe("cloudflared-darwin-arm64.tgz");
    expect(resolvePlatformAsset("linux", "x64")?.assetName).toBe("cloudflared-linux-amd64");
    expect(resolvePlatformAsset("linux", "arm64")?.assetName).toBe("cloudflared-linux-arm64");
  });

  it("extracts SHA-256 digests from GitHub Release body formats", () => {
    const hash = "a".repeat(64);
    const body1 = `Checksums:\ncloudflared-windows-amd64.exe: ${hash}\n`;
    const body2 = `${hash}  cloudflared-linux-amd64\n`;
    expect(parseSha256FromReleaseBody(body1, "cloudflared-windows-amd64.exe")).toBe(hash);
    expect(parseSha256FromReleaseBody(body2, "cloudflared-linux-amd64")).toBe(hash);
    expect(parseSha256FromReleaseBody("no checksum here", "cloudflared-linux-amd64")).toBeNull();
  });

  it("downloads managed binary, verifies SHA-256, and reports progress", async () => {
    const payload = Buffer.from("fake-cloudflared-binary-payload-v2026");
    const sha256 = createHash("sha256").update(payload).digest("hex");
    const assetName = "cloudflared-windows-amd64.exe";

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
                browser_download_url: "https://example.invalid/download/cloudflared.exe",
                size: payload.byteLength,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(payload, {
        status: 200,
        headers: { "content-length": String(payload.byteLength) },
      });
    };

    const manager = new CloudflaredBinaryManager({
      binDir: tmpBinDir,
      platform: "win32",
      arch: "x64",
      fetchImpl: fakeFetch,
      systemFinder: async () => null,
      versionProber: async () => "2026.11.2",
    });

    const events: DownloadProgress[] = [];
    const info = await manager.installManaged((p) => events.push(p));

    expect(info.source).toBe("managed");
    expect(info.version).toBe("2026.11.2");
    expect(info.resolvedPath).toBe(path.join(tmpBinDir, "cloudflared.exe"));
    expect(events.some((e) => e.state === "verifying")).toBe(true);
    expect(events[events.length - 1]?.state).toBe("done");

    const disk = await readFile(info.resolvedPath!);
    expect(disk.equals(payload)).toBe(true);
  });

  it("falls back to direct GitHub release download URL when GitHub API is rate-limited", async () => {
    const payload = Buffer.from("direct-fallback-cloudflared-payload");
    const requestedUrls: string[] = [];

    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("api.github.com")) {
        return new Response("API rate limit exceeded", { status: 403 });
      }
      return new Response(payload, {
        status: 200,
        headers: { "content-length": String(payload.byteLength) },
      });
    };

    const manager = new CloudflaredBinaryManager({
      binDir: tmpBinDir,
      platform: "win32",
      arch: "x64",
      fetchImpl: fakeFetch,
      systemFinder: async () => null,
      versionProber: async () => "2026.11.2",
    });

    const info = await manager.installManaged();
    expect(info.source).toBe("managed");
    expect(info.version).toBe("2026.11.2");
    expect(requestedUrls.some((u) => u.includes("releases/latest/download/cloudflared-windows-amd64.exe"))).toBe(
      true,
    );
    const disk = await readFile(info.resolvedPath!);
    expect(disk.equals(payload)).toBe(true);
  });

  it("rejects tampered downloads on SHA-256 mismatch without leaving corrupt binary", async () => {
    const payload = Buffer.from("tampered-binary");
    const wrongSha = "0".repeat(64);
    const assetName = "cloudflared-windows-amd64.exe";

    const fakeFetch: typeof fetch = async (input) => {
      if (String(input).includes("api.github.com")) {
        return new Response(
          JSON.stringify({
            tag_name: "2026.11.2",
            body: `${assetName}: ${wrongSha}`,
            assets: [
              {
                name: assetName,
                browser_download_url: "https://example.invalid/bad.exe",
                size: payload.byteLength,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(payload, { status: 200 });
    };

    const manager = new CloudflaredBinaryManager({
      binDir: tmpBinDir,
      platform: "win32",
      arch: "x64",
      fetchImpl: fakeFetch,
      systemFinder: async () => null,
    });

    await expect(manager.installManaged()).rejects.toThrow(/SHA-256 mismatch/);
    const inspected = await manager.inspect({ ...DEFAULT_CONFIG, binaryStrategy: "managed" });
    expect(inspected.source).toBe("missing");
  });

  it("respects binaryStrategy priority (managed vs system)", async () => {
    const managedExe = path.join(tmpBinDir, "cloudflared.exe");
    await writeFile(managedExe, "dummy", "utf8");

    const manager = new CloudflaredBinaryManager({
      binDir: tmpBinDir,
      platform: "win32",
      arch: "x64",
      systemFinder: async () => "C:\\Program Files\\cloudflared\\cloudflared.exe",
      versionProber: async (p) => (p === managedExe ? "managed-1" : "sys-1"),
    });

    const autoRes = await manager.inspect({ ...DEFAULT_CONFIG, binaryStrategy: "auto" });
    expect(autoRes.source).toBe("managed");
    expect(autoRes.version).toBe("managed-1");

    const sysRes = await manager.inspect({ ...DEFAULT_CONFIG, binaryStrategy: "system" });
    expect(sysRes.source).toBe("system");
    expect(sysRes.version).toBe("sys-1");
  });
});
