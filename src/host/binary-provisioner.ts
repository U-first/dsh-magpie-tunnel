import { createIdleDownloadProgress } from "../shared/defaults.js";
import type {
  BinaryInfo,
  DownloadProgress,
  LogLevel,
  LogSource,
  TunnelConfig,
  TunnelEngineId,
} from "../shared/types.js";
import type { TunnelEngine } from "./engines/types.js";

export type ProvisionerLogger = (level: LogLevel, source: LogSource, message: string) => void;

/**
 * Coordinates managed sidecar binary inspection, deduplicated background/manual
 * installation, progress reporting, and cancellation/settlement on disposal.
 */
export class BinaryProvisioner {
  private cachedBinaryInfo: BinaryInfo | null = null;
  private downloadProgress: DownloadProgress = createIdleDownloadProgress();
  private downloadAbort: AbortController | null = null;
  private activeDownload: { engineId: TunnelEngineId; promise: Promise<BinaryInfo> } | null = null;

  constructor(
    private readonly getEngine: (id: TunnelEngineId) => TunnelEngine,
    private readonly log: ProvisionerLogger,
  ) {}

  getCachedBinaryInfo(): BinaryInfo | null {
    return this.cachedBinaryInfo;
  }

  getDownloadProgress(): DownloadProgress {
    return { ...this.downloadProgress };
  }

  hasActiveDownload(): boolean {
    return this.activeDownload !== null;
  }

  getActiveDownloadEngineId(): TunnelEngineId | null {
    return this.activeDownload?.engineId ?? null;
  }

  canAutoInstall(cfg: TunnelConfig, engine: TunnelEngine): boolean {
    return (
      cfg.engine === "cloudflared" &&
      cfg.autoInstallBinary &&
      cfg.binaryStrategy !== "system" &&
      typeof engine.installManagedBinary === "function"
    );
  }

  async refresh(cfg: TunnelConfig): Promise<BinaryInfo> {
    const engine = this.getEngine(cfg.engine);
    const info = await engine.inspectBinary(cfg);
    this.cachedBinaryInfo = info;
    return info;
  }

  /**
   * Downloads the managed sidecar binary for `engine`, deduplicating concurrent
   * callers targeting the same engine onto a single in-flight Promise.
   */
  async install(cfg: TunnelConfig, engine: TunnelEngine): Promise<BinaryInfo> {
    if (!engine.installManagedBinary) {
      throw new Error(`Engine "${engine.id}" does not require or support binary downloads`);
    }
    if (this.activeDownload) {
      if (this.activeDownload.engineId === engine.id) {
        return this.activeDownload.promise;
      }
      throw new Error("A binary download is already in progress");
    }

    const controller = new AbortController();
    this.downloadAbort = controller;
    this.log("info", "binary", `Starting managed binary installation for ${engine.id}...`);

    const downloadEntry: { engineId: TunnelEngineId; promise: Promise<BinaryInfo> } = {
      engineId: engine.id,
      promise: Promise.resolve() as unknown as Promise<BinaryInfo>,
    };

    const downloadPromise = (async () => {
      try {
        const info = await engine.installManagedBinary!(
          (progress) => {
            this.downloadProgress = progress;
          },
          controller.signal,
          cfg,
        );
        this.cachedBinaryInfo = info;
        this.log(
          "info",
          "binary",
          `Managed binary ready at ${info.resolvedPath ?? info.managedPath} (${info.version ?? "unknown"})`,
        );
        return info;
      } finally {
        if (this.downloadAbort === controller) {
          this.downloadAbort = null;
        }
        if (this.activeDownload === downloadEntry) {
          this.activeDownload = null;
        }
      }
    })();

    downloadEntry.promise = downloadPromise;
    this.activeDownload = downloadEntry;
    return downloadPromise;
  }

  /**
   * Ensures a usable `cloudflared` executable is present for the Cloudflare domain wizard
   * (auto-downloading the managed binary if enabled).
   */
  async ensureCloudflaredBinary(cfg: TunnelConfig): Promise<string> {
    const cfEngine = this.getEngine("cloudflared");
    let info = await cfEngine.inspectBinary({ ...cfg, engine: "cloudflared" });
    if (info.resolvedPath) {
      if (cfg.engine === "cloudflared") {
        this.cachedBinaryInfo = info;
      }
      return info.resolvedPath;
    }

    const canAuto =
      cfg.autoInstallBinary &&
      cfg.binaryStrategy !== "system" &&
      typeof cfEngine.installManagedBinary === "function";

    if (!canAuto) {
      throw new Error(
        "cloudflared binary not found. Enable Auto-install binary or click 'Download Managed Binary Now' first.",
      );
    }

    this.log(
      "info",
      "wizard",
      "No local cloudflared found — automatically downloading managed binary for Cloudflare domain setup...",
    );
    info = await this.install({ ...cfg, engine: "cloudflared" }, cfEngine);
    if (!info.resolvedPath) {
      throw new Error("Managed cloudflared binary download finished without a valid executable path.");
    }
    return info.resolvedPath;
  }

  cancel(): boolean {
    if (!this.downloadAbort) return false;
    this.downloadAbort.abort();
    this.log("warn", "binary", "Cancelling managed binary download...");
    return true;
  }

  async cancelAndWait(): Promise<void> {
    const inflight = this.activeDownload?.promise;
    this.cancel();
    if (inflight) {
      await inflight.catch(() => {});
    }
  }

  reset(): void {
    this.cachedBinaryInfo = null;
    this.downloadProgress = createIdleDownloadProgress();
  }
}
