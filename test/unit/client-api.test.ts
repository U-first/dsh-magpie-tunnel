import { afterEach, describe, expect, it, vi } from "vitest";
import { requestJson, tunnelApi } from "../../src/client/api.js";
import { setActiveLocale } from "../../src/client/i18n.js";

describe("tunnelApi timeout, cancellation, and structured error handling", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    vi.useRealTimers();
    setActiveLocale(null);
    globalThis.fetch = originalFetch;
  });

  it("aborts and rejects default requests after 20s timeout with locale-aware message", async () => {
    vi.useFakeTimers();
    setActiveLocale("en");
    globalThis.fetch = vi.fn((_input: unknown, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    }) as unknown as typeof fetch;

    const pending = tunnelApi.stop();
    const assertion = expect(pending).rejects.toThrow(/Request timed out after 20s \(\/stop\)/);
    await vi.advanceTimersByTimeAsync(20_000);
    await assertion;

    setActiveLocale("zh");
    const pendingZh = tunnelApi.stop();
    const assertionZh = expect(pendingZh).rejects.toThrow(/请求超时（20 秒，\/stop）/); 
    await vi.advanceTimersByTimeAsync(20_000);
    await assertionZh;
  });

  it("uses 300s timeout for binary-download-capable /start requests", async () => {
    vi.useFakeTimers();
    setActiveLocale("en");
    globalThis.fetch = vi.fn((_input: unknown, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    }) as unknown as typeof fetch;

    const pending = tunnelApi.start();
    const assertion = expect(pending).rejects.toThrow(/Request timed out after 300s \(\/start\)/);
    await vi.advanceTimersByTimeAsync(299_999);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
  });

  it("distinguishes external AbortSignal cancellation from timeout", async () => {
    setActiveLocale("zh");
    globalThis.fetch = vi.fn((_input: unknown, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    }) as unknown as typeof fetch;

    const external = new AbortController();
    const pending = requestJson("/state", { method: "GET", signal: external.signal }, 20_000);
    external.abort();
    await expect(pending).rejects.toThrow(/请求已取消（\/state）/); 
  });

  it("returns structured { ok: false, snapshot } errors on non-2xx while throwing on unstructured HTTP errors", async () => {
    const structuredPayload = {
      ok: false,
      error: "port in use",
      snapshot: { phase: "error", lastError: "port in use" },
    };
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify(structuredPayload), {
        status: 409,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const res = await tunnelApi.start();
    expect(res.ok).toBe(false);
    expect(res.error).toBe("port in use");
    expect(res.snapshot).toEqual(structuredPayload.snapshot);

    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    await expect(tunnelApi.stop()).rejects.toThrow("Unauthorized");
  });
});
