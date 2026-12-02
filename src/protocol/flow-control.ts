/**
 * Sliding-window stream flow control shared by Host and Cloudflare Edge.
 *
 * Bounds in-flight memory per stream so large attachments (e.g. multi-megabyte
 * images/audio uploads) never exceed Cloudflare Worker's 128 MiB memory ceiling
 * or 1 MiB WebSocket message limit, while keeping small SSE chunks zero-buffered.
 */

export const DEFAULT_INITIAL_WINDOW_BYTES = 256 * 1024;
export const MAX_STREAM_WINDOW_BYTES = 4 * 1024 * 1024;
export const WINDOW_REFILL_RATIO = 0.5;

export interface FlowControlOptions {
  initialWindowBytes?: number;
  maxWindowBytes?: number;
}

/**
 * Sender-side credit tracker. Blocks chunk transmission cleanly when the peer's
 * receive window is exhausted and wakes immediately when a WINDOW frame arrives.
 */
export class SendWindow {
  private available: number;
  private closedError: Error | null = null;
  private waiters: Array<{
    resolve: () => void;
    reject: (err: Error) => void;
  }> = [];

  constructor(initialWindowBytes: number = DEFAULT_INITIAL_WINDOW_BYTES) {
    this.available = Math.max(1, initialWindowBytes);
  }

  get availableBytes(): number {
    return this.available;
  }

  /**
   * Reserves up to `wantedBytes` from the send window. Waits if window is empty.
   * Returns the exact number of bytes permitted to send in the next DATA frame.
   */
  async acquire(wantedBytes: number, signal?: AbortSignal): Promise<number> {
    if (wantedBytes <= 0) return 0;
    if (this.closedError) {
      throw this.closedError;
    }
    if (signal?.aborted) {
      throw new Error("Stream send aborted");
    }

    while (this.available <= 0) {
      if (this.closedError) {
        throw this.closedError;
      }
      if (signal?.aborted) {
        throw new Error("Stream send aborted");
      }

      await new Promise<void>((resolve, reject) => {
        const waiter = {
          resolve: () => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
          },
          reject: (err: Error) => {
            signal?.removeEventListener("abort", onAbort);
            reject(err);
          },
        };
        const onAbort = () => {
          this.waiters = this.waiters.filter((w) => w !== waiter);
          reject(new Error("Stream send aborted"));
        };
        if (signal) {
          signal.addEventListener("abort", onAbort, { once: true });
        }
        this.waiters.push(waiter);
      });
    }

    if (this.closedError) {
      throw this.closedError;
    }

    const granted = Math.min(wantedBytes, this.available);
    this.available -= granted;
    return granted;
  }

  /** Applies incoming WINDOW credit from peer and wakes any blocked sender. */
  grant(bytes: number): void {
    if (bytes <= 0 || this.closedError) return;
    this.available += bytes;
    const pending = this.waiters;
    this.waiters = [];
    for (const waiter of pending) {
      waiter.resolve();
    }
  }

  /** Fails any blocked acquire() calls when the stream or tunnel closes. */
  close(reason = "Stream closed"): void {
    if (this.closedError) return;
    this.closedError = new Error(reason);
    const pending = this.waiters;
    this.waiters = [];
    for (const waiter of pending) {
      waiter.reject(this.closedError);
    }
  }
}

/**
 * Receiver-side window tracker. Enforces peer credit discipline and computes
 * WINDOW grants as downstream consumers drain buffered chunks.
 */
export class ReceiveWindow {
  private currentWindow: number;
  private readonly maxWindow: number;
  private inFlight = 0;
  private unackedConsumed = 0;
  private windowStartMs = Date.now();
  private consumedInEpoch = 0;

  constructor(options: FlowControlOptions = {}) {
    this.currentWindow = Math.max(1, options.initialWindowBytes ?? DEFAULT_INITIAL_WINDOW_BYTES);
    this.maxWindow = Math.max(this.currentWindow, options.maxWindowBytes ?? MAX_STREAM_WINDOW_BYTES);
  }

  get windowBytes(): number {
    return this.currentWindow;
  }

  get inFlightBytes(): number {
    return this.inFlight;
  }

  /**
   * Records incoming DATA bytes. Returns `false` if the sender violated its
   * granted window budget (caller should RESET the stream).
   */
  onReceive(bytes: number): boolean {
    if (bytes < 0) return false;
    if (this.inFlight + bytes > this.currentWindow) {
      return false;
    }
    this.inFlight += bytes;
    return true;
  }

  /**
   * Records bytes accepted by the downstream consumer (local HTTP socket or
   * public ReadableStream). Returns the WINDOW grant size to send back, or 0
   * if below the refill threshold.
   */
  onConsume(bytes: number, nowMs: number = Date.now()): number {
    if (bytes <= 0) return 0;
    this.inFlight = Math.max(0, this.inFlight - bytes);
    this.unackedConsumed += bytes;
    this.consumedInEpoch += bytes;

    const threshold = Math.max(1, Math.floor(this.currentWindow * WINDOW_REFILL_RATIO));
    if (this.unackedConsumed < threshold) {
      return 0;
    }

    let grant = this.unackedConsumed;
    this.unackedConsumed = 0;

    // Adaptively widen the window up to maxWindow when a full window drains
    // briskly (< 1s) with an empty queue, keeping high-throughput uploads fast.
    if (
      this.consumedInEpoch >= this.currentWindow &&
      this.inFlight === 0 &&
      this.currentWindow < this.maxWindow
    ) {
      const elapsedMs = nowMs - this.windowStartMs;
      if (elapsedMs < 1_000) {
        const nextWindow = Math.min(this.maxWindow, this.currentWindow * 2);
        grant += nextWindow - this.currentWindow;
        this.currentWindow = nextWindow;
      }
      this.consumedInEpoch = 0;
      this.windowStartMs = nowMs;
    }

    return grant;
  }
}
