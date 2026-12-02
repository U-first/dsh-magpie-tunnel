import { describe, expect, it, vi } from "vitest";

const stateValues: unknown[] = [];
const stateSetters: Array<ReturnType<typeof vi.fn>> = [];
let stateIdx = 0;

vi.mock("react", () => ({
  default: {
    useState: (initial?: unknown) => {
      const idx = stateIdx++;
      if (!(idx in stateValues)) {
        stateValues[idx] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        stateSetters[idx] = vi.fn((next: unknown) => {
          stateValues[idx] = typeof next === "function" ? (next as (prev: unknown) => unknown)(stateValues[idx]) : next;
        });
      }
      return [stateValues[idx], stateSetters[idx]];
    },
    useEffect: () => {},
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
      type,
      props: { ...(props ?? {}), children },
    }),
  },
}));

const startMock = vi.fn();
const stopMock = vi.fn();
const getStateMock = vi.fn();

vi.mock("../../src/client/api.js", () => ({
  tunnelApi: {
    start: (...args: unknown[]) => startMock(...args),
    stop: (...args: unknown[]) => stopMock(...args),
    getState: (...args: unknown[]) => getStateMock(...args),
  },
}));

import { SidebarToggle } from "../../src/client/components/SidebarToggle.js";
import { getCopy } from "../../src/client/i18n.js";
import type { TunnelSnapshot } from "../../src/shared/types.js";

function makeSnapshot(overrides: Partial<TunnelSnapshot> = {}): TunnelSnapshot {
  return {
    phase: "stopped",
    engineId: "worker-ws",
    tunnelMode: "named",
    publicUrl: "https://magpie.example.com",
    originUrl: "http://127.0.0.1:3425",
    protocol: "http2",
    pid: null,
    metricsPort: null,
    startedAt: null,
    uptimeMs: 0,
    lastHealthAt: null,
    lastLatencyMs: null,
    lastError: null,
    configComplete: true,
    missingFields: [],
    hasTunnelToken: false,
    hasWorkerSecret: true,
    hasMagpieApiKey: true,
    magpieApiKeyPreview: "sk-mag••••1234",
    binaryInfo: {
      engine: "worker-ws",
      resolvedPath: null,
      source: "builtin",
      version: "1.0.0",
      managedPath: "",
      platformAsset: null,
    },
    downloadProgress: {
      state: "idle",
      bytesReceived: 0,
      bytesTotal: null,
      percent: null,
      updatedAt: 0,
    },
    cloudflareAuth: {
      phase: "idle",
      hasOriginCert: false,
      certSource: "none",
      certPath: null,
      loginUrl: null,
      error: null,
      updatedAt: 0,
    },
    preflight: null,
    ...overrides,
  };
}

describe("SidebarToggle error surfacing (R2)", () => {
  it("surfaces structured { ok: false, error, snapshot } errors, releases busy, and updates snapshot", async () => {
    stateValues.length = 0;
    stateSetters.length = 0;
    stateIdx = 0;

    const initialSnapshot = makeSnapshot({ phase: "stopped" });
    const failedSnapshot = makeSnapshot({ phase: "error", lastError: "port in use" });
    startMock.mockResolvedValueOnce({
      ok: false,
      error: "port in use",
      snapshot: failedSnapshot,
    });

    // Seed state: [0]=snapshot, [1]=busy, [2]=actionError
    stateValues[0] = initialSnapshot;
    stateSetters[0] = vi.fn((v: unknown) => { stateValues[0] = v; });
    stateValues[1] = false;
    stateSetters[1] = vi.fn((v: unknown) => { stateValues[1] = v; });
    stateValues[2] = null;
    stateSetters[2] = vi.fn((v: unknown) => { stateValues[2] = v; });

    const tree1 = SidebarToggle({ copy: getCopy("zh") }) as unknown as {
      props: { children: Array<{ props?: { onClick?: () => void } } | null> };
    };
    const btn = tree1.props.children[0];
    expect(btn?.props?.onClick).toBeTypeOf("function");

    // Trigger click and flush microtasks
    btn!.props!.onClick!();
    await vi.waitFor(() => {
      expect(stateSetters[1]).toHaveBeenLastCalledWith(false);
    });

    expect(startMock).toHaveBeenCalledTimes(1);
    expect(stateValues[0]).toEqual(failedSnapshot);
    expect(stateValues[1]).toBe(false);
    expect(stateValues[2]).toBe("port in use");

    // Re-render and assert error alert element displays the error text
    stateIdx = 0;
    const tree2 = SidebarToggle({ copy: getCopy("zh") }) as unknown as {
      props: { children: Array<{ type?: string; props?: { role?: string; children?: unknown[] } } | null> };
    };
    const alertEl = tree2.props.children[1];
    expect(alertEl).not.toBeNull();
    expect(alertEl?.props?.role).toBe("alert");
    expect(alertEl?.props?.children).toContain("port in use");
  });
});
