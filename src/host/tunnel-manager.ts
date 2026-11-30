import { createIdleDownloadProgress } from "../shared/defaults.js";
import { maskSecretPreview, redactSensitive } from "../shared/redact.js";
import { assertTransition } from "../shared/state-machine.js";
import type {
  BinaryInfo,
  CloudflareAuthStatus,
  DomainProvisionRequest,
  DomainProvisionResult,
  DownloadProgress,
  LocalImportResult,
  LogEntry,
  MagpieKeyDetectResult,
  PreflightReport,
  PublicVerifyResult,
  TunnelConfig,
  TunnelEngineId,
  TunnelPhase,
  TunnelSnapshot,
} from "../shared/types.js";
import { buildPublicUrl, checkConfigCompleteness } from "../shared/validation.js";
import { CloudflareWizard, type CloudflareWizardOptions } from "./cloudflare-wizard.js";
import { ConfigStore } from "./config-store.js";
import { createEngineRegistry, type EngineRegistryOptions } from "./engines/registry.js";
import type { EngineRunningHandle, TunnelEngine } from "./engines/types.js";
import { importLocalCloudflaredConfig, type LocalImportOptions } from "./local-import.js";
import { LogBuffer } from "./log-buffer.js";
import {
  detectLocalMagpieApiKey,
  verifyPublicEndpoint,
  type MagpieKeyDetectOptions,
  type PublicVerifyOptions,
} from "./magpie-key.js";
import { runPreflight, type PreflightOptions } from "./preflight.js";

export interface TunnelManagerOptions {
  dataDir?: string;
  engines?: Map<TunnelEngineId, TunnelEngine>;
  engineOptions?: Partial<Omit<EngineRegistryOptions, "binDir" | "runtimeDir">>;
  preflightOptions?: PreflightOptions;
  localImportOptions?: LocalImportOptions;
  wizardOptions?: Partial<Omit<CloudflareWizardOptions, "paths">>;
  magpieKeyDetectOptions?: MagpieKeyDetectOptions;
  publicVerifyOptions?: PublicVerifyOptions;
  logCapacity?: number;
}

/**
 * Orchestrates tunnel finite-state-machine transitions, serialized start/stop locking,
 * automatic zero-install sidecar provisioning, in-plugin Cloudflare domain onboarding,
 * Magpie gateway API key management, preflight safety checks, periodic health probing,
 * and clean disposal.
 */
export class TunnelManager {
  readonly configStore: ConfigStore;
  readonly logs: LogBuffer;
  readonly wizard: CloudflareWizard;
  private readonly engines: Map<TunnelEngineId, TunnelEngine>;
  private readonly preflightOptions: PreflightOptions;
  private readonly localImportOptions: LocalImportOptions;
  private readonly magpieKeyDetectOptions: MagpieKeyDetectOptions;
  private readonly publicVerifyOptions: PublicVerifyOptions;

  private phase: TunnelPhase = "stopped";
  private handle: EngineRunningHandle | null = null;
  private startedAt: number | null = null;
  private lastHealthAt: number | null = null;
  private lastLatencyMs: number | null = null;
  private lastError: string | null = null;
  private lastPreflight: PreflightReport | null = null;
  private cachedBinaryInfo: BinaryInfo | null = null;
  private downloadProgress: DownloadProgress = createIdleDownloadProgress();
  private downloadAbort: AbortController | null = null;
  private activeDownload: { engineId: TunnelEngineId; promise: Promise<BinaryInfo> } | null = null;
  private disposed = false;
  private healthTimer: NodeJS.Timeout | null = null;

  /** Serializes mutating lifecycle operations to eliminate race conditions on rapid clicks. */
  private opChain: Promise<unknown> = Promise.resolve();

  constructor(options: TunnelManagerOptions = {}) {
    this.configStore = new ConfigStore(options.dataDir);
    this.logs = new LogBuffer(options.logCapacity);
    this.preflightOptions = options.preflightOptions ?? {};
    this.localImportOptions = options.localImportOptions ?? {};
    this.magpieKeyDetectOptions = options.magpieKeyDetectOptions ?? {};
    this.publicVerifyOptions = options.publicVerifyOptions ?? {};
    this.wizard = new CloudflareWizard({
      paths: this.configStore.paths,
      ...options.wizardOptions,
    });
    this.engines =
      options.engines ??
      createEngineRegistry({
        binDir: this.configStore.paths.binDir,
        runtimeDir: this.configStore.paths.runtimeDir,
        ...options.engineOptions,
      });
  }

  private runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const next = this.opChain.then(task, task);
    this.opChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private transition(target: TunnelPhase): void {
    this.phase = assertTransition(this.phase, target);
  }

  private getEngine(id: TunnelEngineId): TunnelEngine {
    const engine = this.engines.get(id);
    if (!engine) {
      throw new Error(`Unknown tunnel engine: ${id}`);
    }
    return engine;
  }

  private resolveEffectivePublicUrl(cfg: TunnelConfig): string | null {
    return buildPublicUrl(cfg.hostname);
  }

  async getConfig(): Promise<TunnelConfig> {
    return this.configStore.load();
  }

  async refreshBinaryInfo(config?: TunnelConfig): Promise<BinaryInfo> {
    const cfg = config ?? (await this.configStore.load());
    const engine = this.getEngine(cfg.engine);
    const info = await engine.inspectBinary(cfg);
    this.cachedBinaryInfo = info;
    return info;
  }

  async getSnapshot(options: { refreshBinary?: boolean } = {}): Promise<TunnelSnapshot> {
    const cfg = await this.configStore.load();
    if (
      options.refreshBinary ||
      !this.cachedBinaryInfo ||
      this.cachedBinaryInfo.engine !== cfg.engine
    ) {
      try {
        await this.refreshBinaryInfo(cfg);
      } catch {
        // Keep last known binary info if probe fails.
      }
    }
    const cloudflareAuth = await this.wizard.getAuthStatus();
    const completeness = checkConfigCompleteness(cfg);
    const now = Date.now();
    const uptimeMs =
      this.phase === "running" && this.startedAt !== null ? Math.max(0, now - this.startedAt) : 0;

    return {
      phase: this.phase,
      tunnelMode: cfg.tunnelMode,
      engineId: cfg.engine,
      pid: this.handle?.pid ?? null,
      startedAt: this.startedAt,
      uptimeMs,
      publicUrl: this.resolveEffectivePublicUrl(cfg),
      hasTunnelToken: Boolean(cfg.tunnelToken.trim()),
      hasMagpieApiKey: Boolean(cfg.magpieApiKey.trim()),
      magpieApiKeyPreview: maskSecretPreview(cfg.magpieApiKey),
      cloudflareAuth,
      originUrl: cfg.originUrl,
      protocol: cfg.protocol,
      metricsPort: this.handle?.metricsPort ?? null,
      lastHealthAt: this.lastHealthAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      preflight: this.lastPreflight,
      binaryInfo: this.cachedBinaryInfo,
      downloadProgress: { ...this.downloadProgress },
      configComplete: completeness.complete,
      missingFields: completeness.missing,
    };
  }

  async updateConfig(patch: unknown): Promise<{
    ok: boolean;
    config?: TunnelConfig;
    errors?: string[];
    snapshot: TunnelSnapshot;
  }> {
    const res = await this.configStore.update(patch);
    if (!res.ok) {
      return {
        ok: false,
        errors: res.errors,
        snapshot: await this.getSnapshot(),
      };
    }
    this.logs.push(
      "info",
      "manager",
      `Configuration updated (mode=${res.config.tunnelMode}, hostname=${res.config.hostname || "<auto>"}, engine=${res.config.engine}, magpieKey=${res.config.magpieApiKey ? "set" : "unset"})`,
    );
    await this.refreshBinaryInfo(res.config).catch(() => {});
    return {
      ok: true,
      config: res.config,
      snapshot: await this.getSnapshot(),
    };
  }

  async runPreflightCheck(): Promise<{ report: PreflightReport; snapshot: TunnelSnapshot }> {
    const cfg = await this.configStore.load();
    this.logs.push(
      "info",
      "preflight",
      `Running 4-gate preflight safety checks (mode=${cfg.tunnelMode})...`,
    );
    const report = await runPreflight(cfg, this.preflightOptions);
    this.lastPreflight = report;
    for (const check of report.checks) {
      const level = check.status === "fail" ? "error" : check.status === "warn" ? "warn" : "info";
      this.logs.push(level, "preflight", `[${check.id}] ${check.status.toUpperCase()}: ${check.message}`);
    }
    return {
      report,
      snapshot: await this.getSnapshot({ refreshBinary: true }),
    };
  }

  private canAutoInstallBinary(cfg: TunnelConfig, engine: TunnelEngine): boolean {
    return (
      cfg.autoInstallBinary &&
      cfg.binaryStrategy !== "system" &&
      typeof engine.installManagedBinary === "function" &&
      (cfg.engine === "cloudflared" || Boolean(cfg.libcfdReleaseUrl.trim()))
    );
  }

  private async runBinaryInstallInternal(
    cfg: TunnelConfig,
    engine: TunnelEngine,
  ): Promise<BinaryInfo> {
    if (!engine.installManagedBinary) {
      throw new Error(`Engine "${cfg.engine}" does not support automatic binary download`);
    }
    if (this.activeDownload) {
      if (this.activeDownload.engineId === engine.id) {
        return this.activeDownload.promise;
      }
      throw new Error("A binary download is already in progress");
    }

    const controller = new AbortController();
    this.downloadAbort = controller;
    this.logs.push("info", "binary", `Starting managed binary installation for ${engine.id}...`);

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
        this.logs.push(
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
   * Non-blocking bootstrap executed immediately when the plugin is loaded in DSH:
   *  - If `autoStart` is enabled, runs the full `start()` lifecycle (which also auto-installs if needed).
   *  - Otherwise, if no local kernel binary is found and `autoInstallBinary` is enabled,
   *    proactively downloads the managed sidecar binary into `~/.dsh/magpie-tunnel/bin/` in the background
   *    so brand-new installations are ready immediately without waiting for the first click.
   */
  async bootstrapOnLoad(): Promise<void> {
    if (this.disposed) return;
    const cfg = await this.configStore.load();
    if (this.disposed) return;

    if (cfg.autoStart) {
      await this.start().catch(() => {});
      return;
    }

    const engine = this.getEngine(cfg.engine);
    const binInfo = await this.refreshBinaryInfo(cfg).catch(() => null);
    if (this.disposed) return;
    if (binInfo?.resolvedPath) return;

    if (!this.canAutoInstallBinary(cfg, engine)) return;

    this.logs.push(
      "info",
      "binary",
      `No local ${cfg.engine} kernel found on plugin load — automatically downloading managed sidecar binary in background...`,
    );
    try {
      await this.runBinaryInstallInternal(cfg, engine);
    } catch (err) {
      if (this.disposed) return;
      const message = redactSensitive(err instanceof Error ? err.message : String(err));
      this.logs.push(
        "warn",
        "binary",
        `Background managed binary auto-install did not complete: ${message}`,
      );
    }
  }

  /**
   * Ensures a usable `cloudflared` executable is present for Cloudflare domain wizard actions,
   * auto-downloading the managed binary if enabled.
   */
  private async ensureCloudflaredBinary(cfg: TunnelConfig): Promise<string> {
    const cfEngine = this.getEngine("cloudflared");
    let info = await cfEngine.inspectBinary(cfg);
    if (info.resolvedPath) {
      if (cfg.engine === "cloudflared") {
        this.cachedBinaryInfo = info;
      }
      return info.resolvedPath;
    }

    const canAutoInstall =
      cfg.autoInstallBinary &&
      cfg.binaryStrategy !== "system" &&
      typeof cfEngine.installManagedBinary === "function";

    if (!canAutoInstall) {
      throw new Error(
        "cloudflared binary not found. Enable Auto-install binary or click 'Download Managed Binary Now' first.",
      );
    }

    this.logs.push(
      "info",
      "wizard",
      "No local cloudflared found — automatically downloading managed binary for Cloudflare domain setup...",
    );
    info = await this.runBinaryInstallInternal(cfg, cfEngine);
    if (!info.resolvedPath) {
      throw new Error("Managed cloudflared binary download finished without a valid executable path.");
    }
    return info.resolvedPath;
  }

  async start(): Promise<{ ok: boolean; error?: string; snapshot: TunnelSnapshot }> {
    return this.runExclusive(async () => {
      if (this.phase === "running" && this.handle) {
        return { ok: true, snapshot: await this.getSnapshot() };
      }

      const cfg = await this.configStore.load();
      this.lastError = null;

      try {
        // Check config completeness before downloading a 50+ MB sidecar binary on a brand-new PC.
        const completeness = checkConfigCompleteness(cfg);
        if (!completeness.complete) {
          this.transition("checking");
          const report = await runPreflight(cfg, this.preflightOptions);
          this.lastPreflight = report;
          for (const check of report.checks) {
            const level =
              check.status === "fail" ? "error" : check.status === "warn" ? "warn" : "info";
            this.logs.push(level, "preflight", `[${check.id}] ${check.status.toUpperCase()}: ${check.message}`);
          }
          const firstFail =
            report.checks.find((c) => c.id === "config_and_port" && c.status === "fail") ??
            report.checks.find((c) => c.status === "fail");
          const failMsg = firstFail
            ? firstFail.detail
              ? `${firstFail.message} — ${firstFail.detail}`
              : firstFail.message
            : `Missing required tunnel configuration: ${completeness.missing.join(", ")}`;
          throw new Error(failMsg);
        }

        const engine = this.getEngine(cfg.engine);
        let binInfo = await this.refreshBinaryInfo(cfg);

        // Zero-install auto-provisioning: if no local binary is found, download the managed
        // sidecar automatically into ~/.dsh/magpie-tunnel/bin/ before starting the tunnel.
        if (!binInfo.resolvedPath) {
          const canAutoInstall =
            cfg.autoInstallBinary &&
            cfg.binaryStrategy !== "system" &&
            typeof engine.installManagedBinary === "function" &&
            (cfg.engine === "cloudflared" || Boolean(cfg.libcfdReleaseUrl.trim()));

          if (canAutoInstall) {
            this.transition("installing");
            this.logs.push(
              "info",
              "manager",
              `No local ${cfg.engine} found — automatically downloading managed sidecar binary...`,
            );
            binInfo = await this.runBinaryInstallInternal(cfg, engine);
          } else {
            this.transition("checking");
            throw new Error(
              cfg.engine === "cloudflared"
                ? "cloudflared binary not found. Enable Auto-install binary, download the managed binary, or specify a custom binary path."
                : "Phase 3 libcfd sidecar binary not found. Switch engine to cloudflared (auto-installs) or set libcfdBinaryPath / libcfdReleaseUrl.",
            );
          }
        }

        this.transition("checking");

        const report = await runPreflight(cfg, this.preflightOptions);
        this.lastPreflight = report;
        for (const check of report.checks) {
          const level =
            check.status === "fail" ? "error" : check.status === "warn" ? "warn" : "info";
          this.logs.push(level, "preflight", `[${check.id}] ${check.status.toUpperCase()}: ${check.message}`);
        }

        if (!report.ok) {
          const firstFail = report.checks.find((c) => c.status === "fail");
          const failMsg = firstFail
            ? firstFail.detail
              ? `${firstFail.message} — ${firstFail.detail}`
              : firstFail.message
            : "Preflight safety check failed";
          throw new Error(failMsg);
        }

        const metricsPort = report.selectedMetricsPort ?? cfg.metricsPort;
        this.transition("starting");

        const runningHandle = await engine.start({
          config: cfg,
          metricsPort,
          onLog: (level, line) => {
            this.logs.push(level, "engine", line);
          },
          onUnexpectedExit: (code, signal, detail) => {
            this.handleUnexpectedExit(runningHandle, code, signal, detail);
          },
        });

        this.handle = runningHandle;
        this.startedAt = Date.now();
        this.lastHealthAt = this.startedAt;
        this.lastLatencyMs = 0;
        this.transition("running");
        this.startHealthLoop(engine, runningHandle, cfg.healthCheckIntervalMs);

        this.logs.push(
          "info",
          "manager",
          `Tunnel running (mode=${cfg.tunnelMode}, pid=${runningHandle.pid ?? "unknown"}, publicUrl=${this.resolveEffectivePublicUrl(cfg) ?? "pending"})`,
        );

        return { ok: true, snapshot: await this.getSnapshot() };
      } catch (err) {
        const isCancelled =
          err instanceof Error &&
          (err.name === "AbortError" || /download cancelled/i.test(err.message));
        const message = redactSensitive(err instanceof Error ? err.message : String(err));
        this.clearHealthLoop();
        this.handle = null;
        this.startedAt = null;
        if (isCancelled) {
          this.lastError = null;
          if (this.phase !== "stopped") {
            this.transition("stopped");
          }
          this.logs.push("warn", "manager", "Start cancelled while downloading managed binary.");
        } else {
          this.lastError = message;
          if (this.phase !== "error") {
            this.transition("error");
          }
          this.logs.push("error", "manager", `Start aborted: ${message}`);
        }
        return { ok: false, error: message, snapshot: await this.getSnapshot() };
      }
    });
  }

  async stop(): Promise<{ ok: boolean; error?: string; snapshot: TunnelSnapshot }> {
    // Allow cancelling an in-progress auto-install immediately before waiting for opChain.
    if (this.phase === "installing" && this.downloadAbort) {
      this.cancelBinaryDownload();
    }

    return this.runExclusive(async () => {
      this.clearHealthLoop();

      if (!this.handle) {
        if (this.phase !== "stopped") {
          this.transition("stopped");
        }
        this.startedAt = null;
        this.lastLatencyMs = null;
        return { ok: true, snapshot: await this.getSnapshot() };
      }

      const activeHandle = this.handle;
      this.transition("stopping");
      this.logs.push(
        "info",
        "manager",
        `Stopping ${activeHandle.engineId} sidecar (pid=${activeHandle.pid ?? "unknown"})...`,
      );

      try {
        const engine = this.getEngine(activeHandle.engineId);
        await engine.stop(activeHandle);
        this.handle = null;
        this.startedAt = null;
        this.lastLatencyMs = null;
        this.lastError = null;
        this.transition("stopped");
        this.logs.push("info", "manager", "Tunnel stopped cleanly.");
        return { ok: true, snapshot: await this.getSnapshot() };
      } catch (err) {
        const message = redactSensitive(err instanceof Error ? err.message : String(err));
        this.handle = null;
        this.startedAt = null;
        this.lastError = message;
        this.transition("error");
        this.logs.push("error", "manager", `Error while stopping tunnel: ${message}`);
        return { ok: false, error: message, snapshot: await this.getSnapshot() };
      }
    });
  }

  async startCloudflareLogin(): Promise<{
    ok: boolean;
    error?: string;
    cloudflareAuth: CloudflareAuthStatus;
    snapshot: TunnelSnapshot;
  }> {
    try {
      const cfg = await this.configStore.load();
      const binaryPath = await this.ensureCloudflaredBinary(cfg);
      const authStatus = await this.wizard.startLogin(binaryPath, (level, line) => {
        this.logs.push(level, "wizard", line);
      });
      return {
        ok: authStatus.phase !== "error",
        error: authStatus.error ?? undefined,
        cloudflareAuth: authStatus,
        snapshot: await this.getSnapshot({ refreshBinary: true }),
      };
    } catch (err) {
      const message = redactSensitive(err instanceof Error ? err.message : String(err));
      this.logs.push("error", "wizard", `Cloudflare login failed: ${message}`);
      const cloudflareAuth = await this.wizard.getAuthStatus();
      return {
        ok: false,
        error: message,
        cloudflareAuth,
        snapshot: await this.getSnapshot(),
      };
    }
  }

  async cancelCloudflareLogin(): Promise<{
    ok: boolean;
    cloudflareAuth: CloudflareAuthStatus;
    snapshot: TunnelSnapshot;
  }> {
    const cancelled = this.wizard.cancelLogin((level, line) => {
      this.logs.push(level, "wizard", line);
    });
    const cloudflareAuth = await this.wizard.getAuthStatus();
    return {
      ok: cancelled,
      cloudflareAuth,
      snapshot: await this.getSnapshot(),
    };
  }

  async clearCloudflareAuth(): Promise<{
    ok: boolean;
    cloudflareAuth: CloudflareAuthStatus;
    snapshot: TunnelSnapshot;
  }> {
    const cloudflareAuth = await this.wizard.clearPluginAuth((level, line) => {
      this.logs.push(level, "wizard", line);
    });
    return {
      ok: true,
      cloudflareAuth,
      snapshot: await this.getSnapshot(),
    };
  }

  /**
   * One-click Cloudflare hosted-domain provisioning:
   * creates a Named Tunnel, saves its credentials inside `~/.dsh/magpie-tunnel/credentials/`,
   * routes Cloudflare DNS CNAME for the hostname, and writes the Named Tunnel config into `config.json`.
   */
  async provisionCloudflareDomain(request: DomainProvisionRequest): Promise<{
    ok: boolean;
    error?: string;
    provisionResult: DomainProvisionResult;
    config: TunnelConfig;
    snapshot: TunnelSnapshot;
  }> {
    return this.runExclusive(async () => {
      let cfg = await this.configStore.load();
      try {
        const binaryPath = await this.ensureCloudflaredBinary(cfg);
        const provisionResult = await this.wizard.provisionHostedDomain(
          binaryPath,
          request,
          (level, line) => {
            this.logs.push(level, "wizard", line);
          },
        );

        if (
          provisionResult.ok &&
          provisionResult.tunnelId &&
          provisionResult.credentialsFile &&
          provisionResult.hostname
        ) {
          const updated = await this.configStore.update({
            tunnelMode: "named",
            tunnelId: provisionResult.tunnelId,
            credentialsFile: provisionResult.credentialsFile,
            hostname: provisionResult.hostname,
          });
          if (updated.ok) {
            cfg = updated.config;
          }
        }

        return {
          ok: provisionResult.ok,
          error: provisionResult.error,
          provisionResult,
          config: cfg,
          snapshot: await this.getSnapshot({ refreshBinary: true }),
        };
      } catch (err) {
        const message = redactSensitive(err instanceof Error ? err.message : String(err));
        this.logs.push("error", "wizard", `Domain provisioning failed: ${message}`);
        return {
          ok: false,
          error: message,
          provisionResult: { ok: false, error: message },
          config: cfg,
          snapshot: await this.getSnapshot(),
        };
      }
    });
  }

  /**
   * Auto-detects the local Magpie gateway API key from `~/.dsh/settings.yaml`, env,
   * `~/.dsh/.env`, or `~/.dsh/openai-gateway/api-key` and persists it into plugin config.
   */
  async detectAndSaveMagpieKey(): Promise<{
    ok: boolean;
    error?: string;
    magpieKeyDetect: MagpieKeyDetectResult;
    config: TunnelConfig;
    snapshot: TunnelSnapshot;
  }> {
    const detected = await detectLocalMagpieApiKey(this.magpieKeyDetectOptions);
    let config = await this.configStore.load();
    const publicResult: MagpieKeyDetectResult = {
      found: detected.found,
      source: detected.source,
      maskedPreview: detected.maskedPreview,
    };

    if (detected.found && detected.key) {
      const updated = await this.configStore.update({ magpieApiKey: detected.key });
      if (updated.ok) {
        config = updated.config;
        this.logs.push(
          "info",
          "manager",
          `Auto-detected Magpie gateway API key from ${detected.source ?? "local DSH config"} (${detected.maskedPreview ?? "saved"}).`,
        );
      }
      return {
        ok: true,
        magpieKeyDetect: publicResult,
        config,
        snapshot: await this.getSnapshot(),
      };
    }

    this.logs.push(
      "warn",
      "manager",
      "Could not auto-detect Magpie API key from local DSH environment or ~/.dsh files.",
    );
    return {
      ok: false,
      error:
        "No local Magpie API key found in environment, ~/.dsh/.env, or ~/.dsh/openai-gateway/api-key. Please paste it manually.",
      magpieKeyDetect: publicResult,
      config,
      snapshot: await this.getSnapshot(),
    };
  }

  /**
   * Returns the persisted Magpie API key on explicit authenticated user copy request.
   */
  async revealMagpieApiKey(): Promise<{
    ok: boolean;
    magpieApiKey?: string;
    error?: string;
    snapshot: TunnelSnapshot;
  }> {
    const cfg = await this.configStore.load();
    const key = cfg.magpieApiKey.trim();
    if (!key) {
      return {
        ok: false,
        error: "No Magpie gateway API key is currently saved.",
        snapshot: await this.getSnapshot(),
      };
    }
    return {
      ok: true,
      magpieApiKey: key,
      snapshot: await this.getSnapshot(),
    };
  }

  /**
   * Probes the currently active public tunnel URL to verify:
   *  1. Unauthenticated access is blocked (401/403)
   *  2. Saved Magpie API key authenticates cleanly (200 OK)
   */
  async verifyPublicConnection(): Promise<{
    ok: boolean;
    error?: string;
    publicVerify?: PublicVerifyResult;
    snapshot: TunnelSnapshot;
  }> {
    const cfg = await this.configStore.load();
    const publicUrl = this.resolveEffectivePublicUrl(cfg);
    if (!publicUrl) {
      return {
        ok: false,
        error: "No active public URL available. Start the tunnel first.",
        snapshot: await this.getSnapshot(),
      };
    }

    this.logs.push("info", "preflight", `Verifying public tunnel endpoint ${publicUrl}/v1/models...`);
    const result = await verifyPublicEndpoint(publicUrl, cfg.magpieApiKey, this.publicVerifyOptions);
    this.logs.push(
      result.ok ? "info" : "warn",
      "preflight",
      `Public verify (${result.latencyMs}ms): ${result.detail}`,
    );

    return {
      ok: result.ok,
      error: result.ok ? undefined : result.detail,
      publicVerify: result,
      snapshot: await this.getSnapshot(),
    };
  }

  async importLocalConfig(): Promise<{
    result: LocalImportResult;
    config: TunnelConfig;
    snapshot: TunnelSnapshot;
  }> {
    const result = await importLocalCloudflaredConfig(this.localImportOptions);
    let config = await this.configStore.load();

    if (result.found && Object.keys(result.detected).length > 0) {
      const updated = await this.configStore.update({
        ...result.detected,
        tunnelMode: "named",
      });
      if (updated.ok) {
        config = updated.config;
        this.logs.push(
          "info",
          "manager",
          `Imported local cloudflared config from ${result.sourcePath ?? "disk"} (hostname=${config.hostname || "<unset>"})`,
        );
      }
    } else {
      this.logs.push(
        "warn",
        "manager",
        result.warnings[0] ?? "No local cloudflared configuration detected.",
      );
    }

    return {
      result,
      config,
      snapshot: await this.getSnapshot({ refreshBinary: true }),
    };
  }

  async installManagedBinary(): Promise<{ ok: boolean; error?: string; snapshot: TunnelSnapshot }> {
    const cfg = await this.configStore.load();
    const engine = this.getEngine(cfg.engine);
    if (!engine.installManagedBinary) {
      return {
        ok: false,
        error: `Engine "${cfg.engine}" does not support automatic binary download`,
        snapshot: await this.getSnapshot(),
      };
    }
    if (this.activeDownload && this.activeDownload.engineId !== engine.id) {
      return {
        ok: false,
        error: "A binary download is already in progress",
        snapshot: await this.getSnapshot(),
      };
    }

    try {
      await this.runBinaryInstallInternal(cfg, engine);
      return { ok: true, snapshot: await this.getSnapshot() };
    } catch (err) {
      const message = redactSensitive(err instanceof Error ? err.message : String(err));
      this.logs.push("error", "binary", `Binary install did not complete: ${message}`);
      return { ok: false, error: message, snapshot: await this.getSnapshot() };
    }
  }

  cancelBinaryDownload(): boolean {
    if (!this.downloadAbort) return false;
    this.downloadAbort.abort();
    this.logs.push("warn", "binary", "Cancelling managed binary download...");
    return true;
  }

  getLogs(limit?: number): { entries: LogEntry[]; totalBuffered: number } {
    return {
      entries: this.logs.list(limit),
      totalBuffered: this.logs.size(),
    };
  }

  async purgeAllData(): Promise<{ ok: boolean; snapshot: TunnelSnapshot; config: TunnelConfig }> {
    const inflight = this.activeDownload?.promise;
    this.cancelBinaryDownload();
    if (inflight) {
      await inflight.catch(() => {});
    }
    this.wizard.dispose();
    await this.stop();
    await this.configStore.purge();
    this.logs.clear();
    this.lastPreflight = null;
    this.lastError = null;
    this.cachedBinaryInfo = null;
    this.downloadProgress = createIdleDownloadProgress();
    const config = await this.configStore.load();
    return {
      ok: true,
      config,
      snapshot: await this.getSnapshot({ refreshBinary: true }),
    };
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    const inflight = this.activeDownload?.promise;
    this.cancelBinaryDownload();
    if (inflight) {
      await inflight.catch(() => {});
    }
    this.wizard.dispose();
    await this.stop();
  }

  private handleUnexpectedExit(
    exitedHandle: EngineRunningHandle,
    code: number | null,
    signal: NodeJS.Signals | null,
    detail?: string,
  ): void {
    if (this.handle !== exitedHandle) return;
    this.clearHealthLoop();
    this.handle = null;
    this.startedAt = null;
    this.lastLatencyMs = null;
    const base = `Sidecar process exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "null"})`;
    this.lastError = detail ? `${base}: ${redactSensitive(detail)}` : base;
    if (this.phase === "running" || this.phase === "starting") {
      this.transition("error");
    }
  }

  private startHealthLoop(
    engine: TunnelEngine,
    handle: EngineRunningHandle,
    intervalMs: number,
  ): void {
    this.clearHealthLoop();
    this.healthTimer = setInterval(() => {
      if (this.handle !== handle || handle.stopping) return;
      void engine
        .probeHealth(handle, 2_500)
        .then((res) => {
          if (this.handle !== handle || handle.stopping) return;
          this.lastHealthAt = Date.now();
          this.lastLatencyMs = res.latencyMs;
          if (!res.ok) {
            this.logs.push("warn", "manager", `Health check degraded: ${res.detail ?? "unhealthy"}`);
          }
        })
        .catch(() => {});
    }, intervalMs);
    this.healthTimer.unref?.();
  }

  private clearHealthLoop(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
  }
}
