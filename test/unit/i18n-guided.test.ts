import { describe, expect, it } from "vitest";
import { describeMissingSetup, getCopy } from "../../src/client/i18n.js";
import type { TunnelSnapshot } from "../../src/shared/types.js";

function makeSnapshot(overrides: Partial<TunnelSnapshot>): TunnelSnapshot {
  return {
    phase: "stopped",
    engineId: "worker-ws",
    tunnelMode: "named",
    publicUrl: null,
    originUrl: "http://127.0.0.1:3425",
    pid: null,
    startedAt: null,
    uptimeMs: 0,
    lastHealthAt: null,
    lastLatencyMs: null,
    lastError: null,
    configComplete: false,
    missingFields: [],
    hasTunnelToken: false,
    hasWorkerSecret: false,
    hasMagpieApiKey: false,
    magpieApiKeyPreview: null,
    cloudflareAuth: {
      phase: "idle",
      hasOriginCert: false,
      certSource: "none",
      certPath: null,
      loginUrl: null,
      error: null,
      updatedAt: 0,
    },
    protocol: "http2",
    metricsPort: null,
    binaryInfo: null,
    downloadProgress: {
      state: "idle",
      bytesReceived: 0,
      bytesTotal: null,
      percent: null,
      updatedAt: 0,
    },
    preflight: null,
    ...overrides,
  };
}

describe("Guided setup missing-step tooltip (describeMissingSetup)", () => {
  const zh = getCopy("zh");
  const en = getCopy("en");

  it("returns null when configuration is complete", () => {
    expect(
      describeMissingSetup(
        makeSnapshot({ configComplete: true, missingFields: [] }),
        zh,
      ),
    ).toBeNull();
  });

  it("points directly to Steps 1–2 when worker-ws URL or secret is missing", () => {
    const tipZh = describeMissingSetup(
      makeSnapshot({
        engineId: "worker-ws",
        configComplete: false,
        missingFields: ["workerUrl", "workerSecret"],
      }),
      zh,
    );
    expect(tipZh).toContain(zh.startBlockedPrefix);
    expect(tipZh).toContain(zh.startBlockedNeedDeploy);

    const tipEn = describeMissingSetup(
      makeSnapshot({
        engineId: "worker-ws",
        configComplete: false,
        missingFields: ["workerSecret"],
      }),
      en,
    );
    expect(tipEn).toContain(en.startBlockedNeedDeploy);
  });

  it("reports missing cloudflared named/token fields and originUrl accurately", () => {
    const namedTip = describeMissingSetup(
      makeSnapshot({
        engineId: "cloudflared",
        tunnelMode: "named",
        configComplete: false,
        missingFields: ["tunnelId", "credentialsFile", "originUrl"],
      }),
      zh,
    );
    expect(namedTip).toContain(zh.startBlockedNeedCloudflaredNamed);
    expect(namedTip).toContain(zh.startBlockedNeedOrigin);

    const tokenTip = describeMissingSetup(
      makeSnapshot({
        engineId: "cloudflared",
        tunnelMode: "token",
        configComplete: false,
        missingFields: ["tunnelToken"],
      }),
      en,
    );
    expect(tokenTip).toContain(en.startBlockedNeedCloudflaredToken);
  });
});
