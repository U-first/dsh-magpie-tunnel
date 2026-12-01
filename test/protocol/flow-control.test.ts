import { describe, expect, it } from "vitest";
import {
  DEFAULT_INITIAL_WINDOW_BYTES,
  MAX_STREAM_WINDOW_BYTES,
  ReceiveWindow,
  SendWindow,
} from "../../src/protocol/index.js";

describe("sliding-window stream flow control", () => {
  it("SendWindow grants immediately until empty, then blocks until peer WINDOW credit arrives", async () => {
    const win = new SendWindow(100);
    expect(win.availableBytes).toBe(100);

    const first = await win.acquire(60);
    expect(first).toBe(60);
    expect(win.availableBytes).toBe(40);

    const second = await win.acquire(80);
    expect(second).toBe(40);
    expect(win.availableBytes).toBe(0);

    let resolvedThird: number | null = null;
    const thirdPromise = win.acquire(50).then((n) => {
      resolvedThird = n;
      return n;
    });

    await Promise.resolve();
    expect(resolvedThird).toBeNull();

    win.grant(30);
    expect(await thirdPromise).toBe(30);
    expect(win.availableBytes).toBe(0);
  });

  it("SendWindow rejects blocked acquire() on AbortSignal or close()", async () => {
    const win = new SendWindow(16);
    await win.acquire(16);

    const ac = new AbortController();
    const abortedPromise = win.acquire(16, ac.signal);
    ac.abort();
    await expect(abortedPromise).rejects.toThrow(/aborted/i);

    const closedPromise = win.acquire(16);
    win.close("remote_reset");
    await expect(closedPromise).rejects.toThrow(/remote_reset/);

    // Subsequent acquires also fail fast
    await expect(win.acquire(1)).rejects.toThrow(/remote_reset/);
  });

  it("ReceiveWindow enforces credit limit and emits WINDOW refill at 50% threshold", () => {
    const rw = new ReceiveWindow({ initialWindowBytes: 100, maxWindowBytes: 400 });
    expect(rw.windowBytes).toBe(100);

    expect(rw.onReceive(60)).toBe(true);
    expect(rw.inFlightBytes).toBe(60);

    // Exceeding remaining 40 bytes must return false so caller can RESET
    expect(rw.onReceive(41)).toBe(false);
    expect(rw.onReceive(40)).toBe(true);
    expect(rw.inFlightBytes).toBe(100);

    // Consuming < 50% (49 bytes) does not emit a WINDOW frame yet
    expect(rw.onConsume(49, 2_000)).toBe(0);
    // Consuming 1 more byte reaches 50% threshold -> grants 50
    expect(rw.onConsume(1, 2_000)).toBe(50);
    expect(rw.inFlightBytes).toBe(50);
  });

  it("ReceiveWindow adaptively doubles window up to maxWindow when draining briskly", () => {
    const startMs = Date.now();
    const rw = new ReceiveWindow({
      initialWindowBytes: DEFAULT_INITIAL_WINDOW_BYTES,
      maxWindowBytes: MAX_STREAM_WINDOW_BYTES,
    });

    expect(rw.onReceive(DEFAULT_INITIAL_WINDOW_BYTES)).toBe(true);
    // Full window drained in 50ms (< 1s) with empty queue -> doubles window from 256 KiB to 512 KiB
    const grant = rw.onConsume(DEFAULT_INITIAL_WINDOW_BYTES, startMs + 50);
    expect(rw.windowBytes).toBe(DEFAULT_INITIAL_WINDOW_BYTES * 2);
    expect(grant).toBe(DEFAULT_INITIAL_WINDOW_BYTES * 2);
  });
});
