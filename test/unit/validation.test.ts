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

  it("merges valid patches and rejects invalid fields", () => {
    const ok = validateConfigPatch(
      {
        hostname: "https://magpie.ohmyai.de5.net/",
        tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
        credentialsFile: "C:\\Users\\demo\\.cloudflared\\87aabbd3.json",
        protocol: "http2",
        metricsPort: 20245,
      },
      { ...DEFAULT_CONFIG },
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.config.hostname).toBe("magpie.ohmyai.de5.net");
      expect(ok.config.metricsPort).toBe(20245);
      expect(checkConfigCompleteness(ok.config)).toEqual({ complete: true, missing: [] });
    }

    const bad = validateConfigPatch({
      hostname: "invalid_host",
      protocol: "websocket",
      metricsPort: 80,
      engine: "unknown",
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.length).toBeGreaterThanOrEqual(4);
    }
  });
});
