import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearWizardApiToken,
  clearWizardDraft,
  readWizardDraft,
  resetWizardMemoryForTest,
  subscribeWizardDraft,
  updateWizardDraft,
} from "../../src/client/wizard-draft.js";
import type { WorkerInspectResult } from "../../src/shared/types.js";

function createMockSessionStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("wizard-draft client session persistence", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    clearWizardDraft();
    resetWizardMemoryForTest();
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it("retains Step 1 inspect result, hostname, and RAM-only apiToken across panel close/reopen", () => {
    const storage = createMockSessionStorage();
    (globalThis as { window?: unknown }).window = { sessionStorage: storage };

    const inspectResult: WorkerInspectResult = {
      ok: true,
      accounts: [{ id: "acc-1", name: "Main" }],
      selectedAccountId: "acc-1",
      workersSubdomain: "alice",
      zones: [{ id: "zone-1", name: "example.com", status: "active" }],
      existingWorkerDomains: ["ws.example.com"],
      recommendedHostnames: ["ws.example.com"],
    };

    updateWizardDraft({
      apiToken: "cf-super-secret-token-12345",
      accountId: "acc-1",
      hostname: "ws.example.com",
      inspectResult,
      activeTab: "worker-ws",
    });

    // Simulate closing and reopening the plugin settings panel (RAM still intact)
    const reopened = readWizardDraft();
    expect(reopened.apiToken).toBe("cf-super-secret-token-12345");
    expect(reopened.accountId).toBe("acc-1");
    expect(reopened.hostname).toBe("ws.example.com");
    expect(reopened.inspectResult?.ok).toBe(true);
    expect(reopened.inspectResult?.existingWorkerDomains).toEqual(["ws.example.com"]);

    // Verify apiToken was NEVER written into sessionStorage
    const rawStored = storage.getItem("dsh-magpie-tunnel:wizard-progress:v1") ?? "";
    expect(rawStored).not.toContain("cf-super-secret-token-12345");
    expect(rawStored).toContain("ws.example.com");

    // Simulate full page reload (RAM cleared, sessionStorage retained)
    resetWizardMemoryForTest();
    const afterReload = readWizardDraft();
    expect(afterReload.apiToken).toBe("");
    expect(afterReload.accountId).toBe("acc-1");
    expect(afterReload.hostname).toBe("ws.example.com");
    expect(afterReload.inspectResult?.ok).toBe(true);
    expect(afterReload.inspectResult?.existingWorkerDomains).toEqual(["ws.example.com"]);
  });

  it("wipes apiToken on clearWizardApiToken and wipes all state on clearWizardDraft", () => {
    const storage = createMockSessionStorage();
    (globalThis as { window?: unknown }).window = { sessionStorage: storage };

    updateWizardDraft({
      apiToken: "cf-token-xyz",
      hostname: "magpie.example.com",
      accountId: "acc-9",
    });

    clearWizardApiToken();
    const afterTokenClear = readWizardDraft();
    expect(afterTokenClear.apiToken).toBe("");
    expect(afterTokenClear.hostname).toBe("magpie.example.com");

    clearWizardDraft();
    const afterPurge = readWizardDraft();
    expect(afterPurge.apiToken).toBe("");
    expect(afterPurge.hostname).toBe("");
    expect(afterPurge.accountId).toBe("");
    expect(afterPurge.inspectResult).toBeNull();
    expect(storage.getItem("dsh-magpie-tunnel:wizard-progress:v1")).toBeNull();
  });

  it("broadcasts updates to multiple subscribers and clears listeners on resetWizardMemoryForTest", () => {
    const subA = vi.fn();
    const subB = vi.fn();
    const unsubA = subscribeWizardDraft(subA);
    subscribeWizardDraft(subB);

    updateWizardDraft({ hostname: "sync.example.com", accountId: "acc-sync" });
    expect(subA).toHaveBeenCalledTimes(1);
    expect(subB).toHaveBeenCalledTimes(1);
    expect(subA.mock.calls[0]?.[0]?.hostname).toBe("sync.example.com");
    expect(subB.mock.calls[0]?.[0]?.hostname).toBe("sync.example.com");

    unsubA();
    updateWizardDraft({ hostname: "sync2.example.com" });
    expect(subA).toHaveBeenCalledTimes(1);
    expect(subB).toHaveBeenCalledTimes(2);
    expect(subB.mock.calls[1]?.[0]?.hostname).toBe("sync2.example.com");

    resetWizardMemoryForTest();
    updateWizardDraft({ hostname: "after-reset.example.com" });
    expect(subB).toHaveBeenCalledTimes(2);
  });
});
