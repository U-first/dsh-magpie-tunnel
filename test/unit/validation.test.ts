import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/shared/defaults.js";
import {
  buildPublicUrl,
  checkConfigCompleteness,
  extractTryCloudflareUrl,
  normalizeHostname,
  normalizeOriginUrl,
  validateConfigPatch,
} from "../../src/shared/validation.js";

describe("configuration validation and normalization", () => {
  it("normalizes hostnames cleanly", () => {
    expect(normalizeHostname("  https://Magpie.OhMyAI.de5.net/v1/models  ")).toBe(
      "magpie.ohmyai.de5.net",
    );
    expect(normalizeHostname("magpie.example.com:443.")).toBe("magpie.example.com");
    expect(buildPublicUrl("https://magpie.ohmyai.de5.net")).toBe("https://magpie.ohmyai.de5.net");
    expect(buildPublicUrl("not a host")).toBeNull();
  });

  it("extracts ephemeral TryCloudflare URLs from cloudflared output", () => {
    const banner = "2026-11-30 INF |  https://gentle-autumn-breeze.trycloudflare.com  |";
    expect(extractTryCloudflareUrl(banner)).toBe("https://gentle-autumn-breeze.trycloudflare.com");
    expect(extractTryCloudflareUrl("INF Registered tunnel connection")).toBeNull();
  });

  it("validates originUrl protocol and strips trailing path", () => {
    expect(normalizeOriginUrl("http://127.0.0.1:3425/")).toEqual({
      ok: true,
      value: "http://127.0.0.1:3425",
    });
    expect(normalizeOriginUrl("ftp://127.0.0.1:3425").ok).toBe(false);
    expect(normalizeOriginUrl("").ok).toBe(false);
  });

  it("checks mode-aware completeness for quick, token, and named modes", () => {
    // Quick mode requires zero credentials or hostname
    expect(checkConfigCompleteness({ ...DEFAULT_CONFIG, tunnelMode: "quick" })).toEqual({
      complete: true,
      missing: [],
    });

    // Token mode requires tunnelToken
    expect(checkConfigCompleteness({ ...DEFAULT_CONFIG, tunnelMode: "token", tunnelToken: "" })).toEqual({
      complete: false,
      missing: ["tunnelToken"],
    });
    expect(
      checkConfigCompleteness({
        ...DEFAULT_CONFIG,
        tunnelMode: "token",
        tunnelToken: "eyJhIjoiMSIsInQiOiIyIiwicyI6IjMifQ==",
      }),
    ).toEqual({
      complete: true,
      missing: [],
    });

    // Named mode requires tunnelId, credentialsFile, and hostname
    expect(checkConfigCompleteness({ ...DEFAULT_CONFIG, tunnelMode: "named" })).toEqual({
      complete: false,
      missing: ["tunnelId", "credentialsFile", "hostname"],
    });
  });

  it("merges valid patches, preserves masked tunnelToken, and rejects invalid fields", () => {
    const ok = validateConfigPatch(
      {
        tunnelMode: "named",
        hostname: "https://magpie.ohmyai.de5.net/",
        tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
        credentialsFile: "C:\\Users\\demo\\.cloudflared\\87aabbd3.json",
        protocol: "http2",
        metricsPort: 20245,
        autoInstallBinary: false,
      },
      { ...DEFAULT_CONFIG },
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.config.tunnelMode).toBe("named");
      expect(ok.config.hostname).toBe("magpie.ohmyai.de5.net");
      expect(ok.config.metricsPort).toBe(20245);
      expect(ok.config.autoInstallBinary).toBe(false);
      expect(checkConfigCompleteness(ok.config)).toEqual({ complete: true, missing: [] });
    }

    // Empty tunnelToken in a GUI save preserves existing persisted token unless clearTunnelToken is set
    const withToken = {
      ...DEFAULT_CONFIG,
      tunnelMode: "token" as const,
      tunnelToken: "persisted-secret-token",
    };
    const preserved = validateConfigPatch({ tunnelToken: "", hostname: "a.example.com" }, withToken);
    expect(preserved.ok).toBe(true);
    if (preserved.ok) {
      expect(preserved.config.tunnelToken).toBe("persisted-secret-token");
    }

    const cleared = validateConfigPatch({ clearTunnelToken: true }, withToken);
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      expect(cleared.config.tunnelToken).toBe("");
    }

    const bad = validateConfigPatch({
      tunnelMode: "invalid-mode",
      hostname: "invalid_host",
      protocol: "websocket",
      metricsPort: 80,
      engine: "unknown",
      libcfdReleaseUrl: "ftp://bad.example.com/release",
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.length).toBeGreaterThanOrEqual(6);
    }
  });
});
