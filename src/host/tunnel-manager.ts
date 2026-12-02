import { maskSecretPreview, redactSensitive } from "../shared/redact.js";
import { assertTransition } from "../shared/state-machine.js";
import type {
  BinaryInfo,
  CloudflareAuthStatus,
  DomainProvisionRequest,
  DomainProvisionResult,
  LocalImportResult,
  LogEntry,
  MagpieKeyDetectResult,
  PreflightReport,
  PublicVerifyResult,
  TunnelConfig,
  TunnelEngineId,
  TunnelPhase,
  TunnelSnapshot,
  WorkerDeployRequest,
  WorkerDeployResult,
  WorkerInspectRequest,
  WorkerInspectResult,
} from "../shared/types.js";
import { buildPublicUrl, checkConfigCompleteness } from "../shared/validation.js";
import { BinaryProvisioner } from "./binary-provisioner.js";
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
import {
  CloudflareWorkerDeployer,
  type WorkerDeployerOptions,
} from "./worker-deployer.js";

export interface TunnelManagerOptions {
  dataDir?: string;
  engines?: Map<TunnelEngineId, TunnelEngine>;
  engineOptions?: Partial<Omit<EngineRegistryOptions, "binDir" | "runtimeDir">>;
  preflightOptions?: PreflightOptions;
  localImportOptions?: LocalImportOptions;
  wizardOptions?: Partial<Omit<CloudflareWizardOptions, "paths">>;
  workerDeployerOptions?: WorkerDeployerOptions;
  magpieKeyDetectOptions?: MagpieKeyDetectOptions;
  publicVerifyOptions?: PublicVerifyOptions;
  logCapacity?: number;
}

function resolveEffectivePublicUrl(cfg: TunnelConfig): string | null {
  if (cfg.engine === "worker-ws" && cfg.workerUrl.trim()) {
    try {
      const parsed = new URL(cfg.workerUrl.trim());
      if (parsed.protocol === "wss:") parsed.protocol = "https:";
      if (parsed.protocol === "ws:") parsed.protocol = "http:";
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      // Fall through to hostname resolution.
    }
  }
  return buildPublicUrl(cfg.hostname);
}

/**
 * Orchestrates tunnel FSM transitions, serialized start/stop locking, preflight
 * safety checks, dual-engine execution (`worker-ws` zero-binary + `cloudflared`),
 * health probing, onboarding flows, and clean disposal.
 */
export class TunnelManager {
  readonly configStore: ConfigStore;
  readonly logs: LogBuffer;
  readonly wizard: CloudflareWizard;
  readonly workerDeployer: CloudflareWorkerDeployer;
  private readonly engines: Map<TunnelEngineId, TunnelEngine>;
  private readonly provisioner: BinaryProvisioner;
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
  private lastWorkerInspect: WorkerInspectResult | null = null;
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
    this.workerDeployer = new CloudflareWorkerDeployer(options.workerDeployerOptions);
    this.engines =
      options.engines ??
      createEngineRegistry({
        binDir: this.configStore.paths.binDir,
        runtimeDir: this.configStore.paths.runtimeDir,
        ...options.engineOptions,
      });
    this.provisioner = new BinaryProvisioner(
      (id) => this.getEngine(id),
      (level, source, message) => this.logs.push(level, source, message),
    );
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

  private logPreflightReport(report: PreflightReport): void {
    this.lastPreflight = report;
    for (const check of report.checks) {
      const level = check.status === "fail" ? "error" : check.status === "warn" ? "warn" : "info";
      this.logs.push(level, "preflight", `[${check.id}] ${check.status.toUpperCase()}: ${check.message}`);
    }
  }

  async getConfig(): Promise<TunnelConfig> {
    return this.configStore.load();
  }

  async refreshBinaryInfo(config?: TunnelConfig): Promise<BinaryInfo> {
    const cfg = config ?? (await this.configStore.load());
    return this.provisioner.refresh(cfg);
  }

  async getSnapshot(options: { refreshBinary?: boolean } = {}): Promise<TunnelSnapshot> {
    const cfg = await this.configStore.load();
    const cachedBin = this.provisioner.getCachedBinaryInfo();
    if (options.refreshBinary || !cachedBin || cachedBin.engine !== cfg.engine) {
      try {
        await this.provisioner.refresh(cfg);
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
      publicUrl: resolveEffectivePublicUrl(cfg),
      hasTunnelToken: Boolean(cfg.tunnelToken.trim()),
      hasWorkerSecret: Boolean(cfg.workerSecret.trim()),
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
      binaryInfo: this.provisioner.getCachedBinaryInfo(),
      downloadProgress: this.provisioner.getDownloadProgress(),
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
      return { ok: false, errors: res.errors, snapshot: await this.getSnapshot() };
    }
    this.logs.push(
      "info",
      "manager",
      `Configuration updated (engine=${res.config.engine}, mode=${res.config.tunnelMode}, hostname=${res.config.hostname || "<auto>"}, magpieKey=${res.config.magpieApiKey ? "set" : "unset"})`,
    );
    await this.provisioner.refresh(res.config).catch(() => {});
    return { ok: true, config: res.config, snapshot: await this.getSnapshot() };
  }

  async runPreflightCheck(): Promise<{ report: PreflightReport; snapshot: TunnelSnapshot }> {
    const cfg = await this.configStore.load();
    this.logs.push(
      "info",
      "preflight",
      `Running 4-gate preflight safety checks (engine=${cfg.engine}, mode=${cfg.tunnelMode})...`,
    );
    const report = await runPreflight(cfg, this.preflightOptions);
    this.logPreflightReport(report);
    return { report, snapshot: await this.getSnapshot({ refreshBinary: true }) };
  }

  /**
   * Non-blocking bootstrap executed immediately when the plugin is loaded in DSH:
   *  - If `autoStart` is enabled, runs the full `start()` lifecycle.
   *  - Otherwise, for sidecar engines (`cloudflared`), proactively fetches the managed
   *    private binary in the background if missing and `autoInstallBinary` is enabled.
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
    const binInfo = await this.provisioner.refresh(cfg).catch(() => null);
    if (this.disposed || binInfo?.resolvedPath) return;
    if (!this.provisioner.canAutoInstall(cfg, engine)) return;

    this.logs.push(
      "info",
      "binary",
      `Plugin loaded without a local ${cfg.engine} binary — auto-installing managed binary in background...`,
    );
    try {
      await this.provisioner.install(cfg, engine);
    } catch (err) {
      if (this.disposed) return;
      const message = redactSensitive(err instanceof Error ? err.message : String(err));
      this.logs.push("warn", "binary", `Background auto-install did not complete: ${message}`);
    }
  }

  async start(): Promise<{ ok: boolean; error?: string; snapshot: TunnelSnapshot }> {
    return this.runExclusive(async () => {
      if (this.phase === "running" && this.handle) {
        return { ok: true, snapshot: await this.getSnapshot() };
      }

      const cfg = await this.configStore.load();
      this.lastError = null;

      try {
        // Check config completeness before downloading a 50+ MB sidecar binary on a fresh PC.
        const completeness = checkConfigCompleteness(cfg);
        if (!completeness.complete) {
          this.transition("checking");
          const report = await runPreflight(cfg, this.preflightOptions);
          this.logPreflightReport(report);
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
        let binInfo = await this.provisioner.refresh(cfg);

        if (!binInfo.resolvedPath) {
          if (this.provisioner.canAutoInstall(cfg, engine)) {
            this.transition("installing");
            this.logs.push(
              "info",
              "manager",
              `No local ${cfg.engine} found — automatically downloading managed sidecar binary...`,
            );
            binInfo = await this.provisioner.install(cfg, engine);
          } else {
            this.transition("checking");
            throw new Error(
              "cloudflared binary not found. Enable Auto-install binary, download the managed binary, or switch to the zero-binary worker-ws engine.",
            );
          }
        }

        this.transition("checking");
        const report = await runPreflight(cfg, this.preflightOptions);
        this.logPreflightReport(report);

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

        const handleHolder: { current: Awaited<ReturnType<typeof engine.start>> | null } = {
          current: null,
        };
        const runningHandle = await engine.start({
          config: cfg,
          metricsPort,
          onLog: (level, line) => this.logs.push(level, "engine", line),
          onUnexpectedExit: (code, signal, detail) => {
            if (handleHolder.current) {
              this.handleUnexpectedExit(handleHolder.current, code, signal, detail);
            }
          },
        });
        handleHolder.current = runningHandle;

        this.handle = runningHandle;
        this.startedAt = Date.now();
        this.lastHealthAt = this.startedAt;
        this.lastLatencyMs = 0;
        this.transition("running");
        this.startHealthLoop(engine, runningHandle, cfg.healthCheckIntervalMs);

        this.logs.push(
          "info",
          "manager",
          `Tunnel running (engine=${cfg.engine}, mode=${cfg.tunnelMode}, pid=${runningHandle.pid ?? "in-process"}, publicUrl=${resolveEffectivePublicUrl(cfg) ?? "pending"})`,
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
          if (this.phase !== "stopped") this.transition("stopped");
          this.logs.push("warn", "manager", "Start cancelled while downloading managed binary.");
        } else {
          this.lastError = message;
          if (this.phase !== "error") this.transition("error");
          this.logs.push("error", "manager", `Start aborted: ${message}`);
        }
        return { ok: false, error: message, snapshot: await this.getSnapshot() };
      }
    });
  }

  async stop(): Promise<{ ok: boolean; error?: string; snapshot: TunnelSnapshot }> {
    if (this.phase === "installing" && this.provisioner.hasActiveDownload()) {
      this.provisioner.cancel();
    }

    return this.runExclusive(async () => {
      this.clearHealthLoop();

      if (!this.handle) {
        if (this.phase !== "stopped") this.transition("stopped");
        this.startedAt = null;
        this.lastLatencyMs = null;
        return { ok: true, snapshot: await this.getSnapshot() };
      }

      const activeHandle = this.handle;
      this.transition("stopping");
      this.logs.push(
        "info",
        "manager",
        `Stopping ${activeHandle.engineId} tunnel (pid=${activeHandle.pid ?? "in-process"})...`,
      );

      try {
        await this.getEngine(activeHandle.engineId).stop(activeHandle);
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
      const binaryPath = await this.provisioner.ensureCloudflaredBinary(cfg);
      const cloudflareAuth = await this.wizard.startLogin(binaryPath, (level, line) => {
        this.logs.push(level, "wizard", line);
      });
      return {
        ok: cloudflareAuth.phase !== "error",
        error: cloudflareAuth.error ?? undefined,
        cloudflareAuth,
        snapshot: await this.getSnapshot({ refreshBinary: true }),
      };
    } catch (err) {
      const message = redactSensitive(err instanceof Error ? err.message : String(err));
      this.logs.push("error", "wizard", `Cloudflare login failed: ${message}`);
      const cloudflareAuth = await this.wizard.getAuthStatus();
      return { ok: false, error: message, cloudflareAuth, snapshot: await this.getSnapshot() };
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
    return {
      ok: cancelled,
      cloudflareAuth: await this.wizard.getAuthStatus(),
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
    return { ok: true, cloudflareAuth, snapshot: await this.getSnapshot() };
  }

  getLastWorkerInspect(): WorkerInspectResult | null {
    return this.lastWorkerInspect;
  }

  async inspectCloudflareWorker(request: WorkerInspectRequest): Promise<{
    ok: boolean;
    error?: string;
    workerInspect: WorkerInspectResult;
    snapshot: TunnelSnapshot;
  }> {
    const workerInspect = await this.workerDeployer.inspectAccount(request, (level, line) => {
      this.logs.push(level, "wizard", line);
    });
    if (workerInspect.ok) {
      this.lastWorkerInspect = workerInspect;
    }
    return {
      ok: workerInspect.ok,
      error: workerInspect.error,
      workerInspect,
      snapshot: await this.getSnapshot(),
    };
  }

  async deployCloudflareWorker(request: WorkerDeployRequest): Promise<{
    ok: boolean;
    error?: string;
    workerDeploy: WorkerDeployResult;
    config: TunnelConfig;
    snapshot: TunnelSnapshot;
  }> {
    return this.runExclusive(async () => {
      let cfg = await this.configStore.load();
      try {
        const execution = await this.workerDeployer.deployEdgeWorker(
          request,
          cfg.workerSecret,
          (level, line) => this.logs.push(level, "wizard", line),
        );
        const deployResult = execution.result;

        if (
          deployResult.ok &&
          deployResult.workerUrl &&
          deployResult.hostname &&
          execution.workerSecret
        ) {
          const updated = await this.configStore.update({
            engine: "worker-ws",
            workerUrl: deployResult.workerUrl,
            hostname: deployResult.hostname,
            workerSecret: execution.workerSecret,
          });
          if (updated.ok) {
            cfg = updated.config;
            deployResult.steps.push({
              id: "config",
              ok: true,
              status: "ok",
              message: `Switched local engine to zero-binary worker-ws (${deployResult.workerUrl})`,
            });
            this.logs.push(
              "info",
              "wizard",
              `Zero-binary Worker deployed and saved (url=${deployResult.workerUrl}, route=${deployResult.routeKind ?? "unknown"}).`,
            );

            // If a tunnel is already running, hot-reconnect it immediately to the newly deployed endpoint/secret.
            if (this.phase === "running" && this.handle) {
              const prevHandle = this.handle;
              this.clearHealthLoop();
              try {
                await this.getEngine(prevHandle.engineId).stop(prevHandle);
              } catch {
                // Best-effort cleanup of previous handle before reconnecting.
              }
              this.handle = null;
              try {
                const nextEngine = this.getEngine(cfg.engine);
                const nextHandleHolder: { current: Awaited<ReturnType<typeof nextEngine.start>> | null } = {
                  current: null,
                };
                const nextHandle = await nextEngine.start({
                  config: cfg,
                  metricsPort: cfg.metricsPort,
                  onLog: (level, line) => this.logs.push(level, "engine", line),
                  onUnexpectedExit: (code, signal, detail) => {
                    if (nextHandleHolder.current) {
                      this.handleUnexpectedExit(nextHandleHolder.current, code, signal, detail);
                    }
                  },
                });
                nextHandleHolder.current = nextHandle;
                this.handle = nextHandle;
                this.startedAt = Date.now();
                this.lastHealthAt = this.startedAt;
                this.lastLatencyMs = 0;
                this.lastError = null;
                this.startHealthLoop(nextEngine, nextHandle, cfg.healthCheckIntervalMs);
                deployResult.reconnected = true;
                deployResult.steps.push({
                  id: "config",
                  ok: true,
                  status: "ok",
                  message: `Hot-reconnected active tunnel to ${deployResult.workerUrl}`,
                });
                this.logs.push(
                  "info",
                  "manager",
                  `Hot-reconnected active tunnel to ${deployResult.workerUrl}`,
                );
              } catch (reconnectErr) {
                const reconnectMsg = redactSensitive(
                  reconnectErr instanceof Error ? reconnectErr.message : String(reconnectErr),
                );
                this.startedAt = null;
                this.lastLatencyMs = null;
                this.lastError = reconnectMsg;
                if ((this.phase as TunnelPhase) !== "stopped") this.transition("stopped");
                deployResult.reconnected = false;
                deployResult.steps.push({
                  id: "config",
                  ok: false,
                  status: "pending",
                  message: `New domain saved, awaiting manual Start (${reconnectMsg})`,
                });
                this.logs.push(
                  "warn",
                  "manager",
                  `Hot-reconnect deferred after deploy: ${reconnectMsg}`,
                );
              }
            }
          } else {
            const errMsg = updated.errors.join("; ");
            deployResult.ok = false;
            deployResult.error = errMsg;
            deployResult.steps.push({ id: "config", ok: false, message: errMsg });
          }
        }

        return {
          ok: deployResult.ok,
          error: deployResult.error,
          workerDeploy: deployResult,
          config: cfg,
          snapshot: await this.getSnapshot({ refreshBinary: true }),
        };
      } catch (err) {
        const message = redactSensitive(
          err instanceof Error ? err.message : String(err),
          request.apiToken ? [request.apiToken] : undefined,
        );
        this.logs.push("error", "wizard", `Worker deployment failed: ${message}`);
        return {
          ok: false,
          error: message,
          workerDeploy: { ok: false, steps: [], error: message },
          config: cfg,
          snapshot: await this.getSnapshot(),
        };
      }
    });
  }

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
        const binaryPath = await this.provisioner.ensureCloudflaredBinary(cfg);
        const provisionResult = await this.wizard.provisionHostedDomain(
          binaryPath,
          request,
          (level, line) => this.logs.push(level, "wizard", line),
        );

        if (
          provisionResult.ok &&
          provisionResult.tunnelId &&
          provisionResult.credentialsFile &&
          provisionResult.hostname
        ) {
          const updated = await this.configStore.update({
            engine: "cloudflared",
            tunnelMode: "named",
            tunnelId: provisionResult.tunnelId,
            credentialsFile: provisionResult.credentialsFile,
            hostname: provisionResult.hostname,
          });
          if (updated.ok) cfg = updated.config;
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
      return { ok: true, magpieKeyDetect: publicResult, config, snapshot: await this.getSnapshot() };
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
    return { ok: true, magpieApiKey: key, snapshot: await this.getSnapshot() };
  }

  async verifyPublicConnection(): Promise<{
    ok: boolean;
    error?: string;
    publicVerify?: PublicVerifyResult;
    snapshot: TunnelSnapshot;
  }> {
    const cfg = await this.configStore.load();
    const publicUrl = resolveEffectivePublicUrl(cfg);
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
        engine: "cloudflared",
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

    return { result, config, snapshot: await this.getSnapshot({ refreshBinary: true }) };
  }

  async installManagedBinary(): Promise<{ ok: boolean; error?: string; snapshot: TunnelSnapshot }> {
    const cfg = await this.configStore.load();
    const engine = this.getEngine(cfg.engine);
    if (!engine.installManagedBinary) {
      return {
        ok: false,
        error: `Engine "${cfg.engine}" is built-in (zero-binary) and does not need binary downloads`,
        snapshot: await this.getSnapshot(),
      };
    }
    const activeId = this.provisioner.getActiveDownloadEngineId();
    if (activeId && activeId !== engine.id) {
      return {
        ok: false,
        error: "A binary download is already in progress",
        snapshot: await this.getSnapshot(),
      };
    }

    try {
      await this.provisioner.install(cfg, engine);
      return { ok: true, snapshot: await this.getSnapshot() };
    } catch (err) {
      const message = redactSensitive(err instanceof Error ? err.message : String(err));
      this.logs.push("error", "binary", `Binary install did not complete: ${message}`);
      return { ok: false, error: message, snapshot: await this.getSnapshot() };
    }
  }

  cancelBinaryDownload(): boolean {
    return this.provisioner.cancel();
  }

  getLogs(limit?: number): { entries: LogEntry[]; totalBuffered: number } {
    return { entries: this.logs.list(limit), totalBuffered: this.logs.size() };
  }

  async purgeAllData(): Promise<{ ok: boolean; snapshot: TunnelSnapshot; config: TunnelConfig }> {
    await this.provisioner.cancelAndWait();
    this.wizard.dispose();
    await this.stop();
    await this.configStore.purge();
    this.logs.clear();
    this.lastPreflight = null;
    this.lastWorkerInspect = null;
    this.lastError = null;
    this.provisioner.reset();
    const config = await this.configStore.load();
    return { ok: true, config, snapshot: await this.getSnapshot({ refreshBinary: true }) };
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.provisioner.cancelAndWait();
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
    const base = `Tunnel engine exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "null"})`;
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
