import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/shared/defaults.js";
import {
  buildPublicUrl,
  checkConfigCompleteness,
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

  it("validates originUrl protocol and strips trailing path", () => {
    expect(normalizeOriginUrl("http://127.0.0.1:3425/")).toEqual({
      ok: true,
      value: "http://127.0.0.1:3425",
    });
    expect(normalizeOriginUrl("ftp://127.0.0.1:3425").ok).toBe(false);
    expect(normalizeOriginUrl("").ok).toBe(false);
  });

  it("checks engine- and mode-aware completeness for worker-ws, named, and token modes", () => {
    // Cloudflared token mode requires tunnelToken
    expect(
      checkConfigCompleteness({
        ...DEFAULT_CONFIG,
        engine: "cloudflared",
        tunnelMode: "token",
        tunnelToken: "",
      }),
    ).toEqual({
      complete: false,
      missing: ["tunnelToken"],
    });
    expect(
      checkConfigCompleteness({
        ...DEFAULT_CONFIG,
        engine: "cloudflared",
        tunnelMode: "token",
        tunnelToken: "eyJhIjoiMSIsInQiOiIyIiwicyI6IjMifQ==",
      }),
    ).toEqual({
      complete: true,
      missing: [],
    });

    // Cloudflared named mode requires tunnelId, credentialsFile, and hostname
    expect(
      checkConfigCompleteness({
        ...DEFAULT_CONFIG,
        engine: "cloudflared",
        tunnelMode: "named",
      }),
    ).toEqual({
      complete: false,
      missing: ["tunnelId", "credentialsFile", "hostname"],
    });

    // Default zero-binary worker-ws engine requires workerUrl (or hostname) and workerSecret
    expect(checkConfigCompleteness({ ...DEFAULT_CONFIG })).toEqual({
      complete: false,
      missing: ["workerUrl", "workerSecret"],
    });
    expect(
      checkConfigCompleteness({
        ...DEFAULT_CONFIG,
        engine: "worker-ws",
        workerUrl: "https://magpie.example.com",
        workerSecret: "super-secret-value-1234",
      }),
    ).toEqual({
      complete: true,
      missing: [],
    });
  });

  it("merges valid patches, preserves masked tunnelToken, and rejects invalid fields", () => {
    const ok = validateConfigPatch(
      {
        engine: "cloudflared",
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

    // Empty workerSecret in GUI save preserves persisted secret unless clearWorkerSecret is set
    const withWorkerSecret = {
      ...DEFAULT_CONFIG,
      engine: "worker-ws" as const,
      workerUrl: "https://magpie.example.com",
      workerSecret: "persisted-worker-secret",
    };
    const preservedSecret = validateConfigPatch({ workerSecret: "" }, withWorkerSecret);
    expect(preservedSecret.ok).toBe(true);
    if (preservedSecret.ok) {
      expect(preservedSecret.config.workerSecret).toBe("persisted-worker-secret");
    }
    const clearedSecret = validateConfigPatch({ clearWorkerSecret: true }, withWorkerSecret);
    expect(clearedSecret.ok).toBe(true);
    if (clearedSecret.ok) {
      expect(clearedSecret.config.workerSecret).toBe("");
    }

    const bad = validateConfigPatch({
      tunnelMode: "quick",
      hostname: "invalid_host",
      protocol: "websocket",
      metricsPort: 80,
      engine: "unknown",
      workerUrl: "ftp://bad.example.com/worker",
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.length).toBeGreaterThanOrEqual(6);
    }
  });
});
