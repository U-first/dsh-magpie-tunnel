import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import type { BinaryInfo, DownloadProgress, TunnelConfig } from "../../../shared/types.js";
import { extractTryCloudflareUrl } from "../../../shared/validation.js";
import { terminateProcessTree } from "../../process-reaper.js";
import type {
  EngineHealthResult,
  EngineRunningHandle,
  EngineStartContext,
  TunnelEngine,
} from "../types.js";
import { CloudflaredBinaryManager, type BinaryManagerOptions } from "./binary-manager.js";
import { writeRuntimeConfig } from "./config-gen.js";

export interface CommandOverride {
  command: string;
  prefixArgs?: string[];
  env?: NodeJS.ProcessEnv;
}

export interface CloudflaredEngineOptions {
  binDir: string;
  runtimeDir: string;
  binaryManager?: CloudflaredBinaryManager;
  binaryManagerOptions?: Omit<BinaryManagerOptions, "binDir">;
  fetchImpl?: typeof fetch;
  /** Test hook: launch a custom command (e.g. node fake-cloudflared.mjs) instead of real binary. */
  commandOverride?: CommandOverride;
  readyPollIntervalMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

async function fetchReady(
  fetchImpl: typeof fetch,
  metricsPort: number,
  timeoutMs: number,
): Promise<EngineHealthResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetchImpl(`http://127.0.0.1:${metricsPort}/ready`, {
      method: "GET",
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (res.ok) {
      return { ok: true, latencyMs, detail: `HTTP ${res.status}` };
    }
    const text = await res.text().catch(() => "");
    return {
      ok: false,
      latencyMs,
      detail: `HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ""}`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      detail: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Primary production sidecar engine backed by official `cloudflared`.
 * Supports all three modes:
 * - `quick`: zero-config TryCloudflare (`cloudflared tunnel --url <originUrl>`)
 * - `token`: remote-managed Cloudflare Dashboard tunnel (`TUNNEL_TOKEN` env var)
 * - `named`: local credentials JSON + isolated runtime `config.yml`
 */
export class CloudflaredSidecarEngine implements TunnelEngine {
  readonly id = "cloudflared" as const;
  readonly displayName = "Cloudflared Sidecar";

  readonly binaryManager: CloudflaredBinaryManager;
  private readonly runtimeDir: string;
  private readonly fetchImpl: typeof fetch;
  private readonly commandOverride?: CommandOverride;
  private readonly readyPollIntervalMs: number;

  constructor(options: CloudflaredEngineOptions) {
    this.runtimeDir = options.runtimeDir;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.commandOverride = options.commandOverride;
    this.readyPollIntervalMs = options.readyPollIntervalMs ?? 200;
    this.binaryManager =
      options.binaryManager ??
      new CloudflaredBinaryManager({
        binDir: options.binDir,
        ...options.binaryManagerOptions,
      });
  }

  async inspectBinary(config: TunnelConfig): Promise<BinaryInfo> {
    if (this.commandOverride) {
      return {
        engine: "cloudflared",
        resolvedPath: this.commandOverride.command,
        source: "custom",
        version: "test-override",
        managedPath: this.binaryManager.getManagedBinaryPath(),
        platformAsset: this.binaryManager.getPlatformAsset()?.assetName ?? null,
      };
    }
    return this.binaryManager.inspect(config);
  }

  async installManagedBinary(
    onProgress: (progress: DownloadProgress) => void,
    signal?: AbortSignal,
  ): Promise<BinaryInfo> {
    return this.binaryManager.installManaged(onProgress, signal);
  }

  async start(ctx: EngineStartContext): Promise<EngineRunningHandle> {
    const { config, metricsPort, onLog, onUnexpectedExit, onPublicUrl } = ctx;

    let command: string;
    let prefixArgs: string[] = [];
    if (this.commandOverride) {
      command = this.commandOverride.command;
      prefixArgs = this.commandOverride.prefixArgs ?? [];
    } else {
      const bin = await this.inspectBinary(config);
      if (!bin.resolvedPath) {
        throw new Error(
          `cloudflared binary not found (managedPath=${bin.managedPath}). Download the managed binary or set a custom binary path.`,
        );
      }
      command = bin.resolvedPath;
    }

    const args: string[] = [
      ...prefixArgs,
      "tunnel",
      "--no-autoupdate",
      "--metrics",
      `127.0.0.1:${metricsPort}`,
    ];
    if (config.edgeIpVersion !== "auto") {
      args.push("--edge-ip-version", config.edgeIpVersion);
    }
    if (config.protocol !== "auto") {
      args.push("--protocol", config.protocol);
    }

    let runtimeConfigPath: string | undefined;
    const spawnEnv: NodeJS.ProcessEnv = {
      ...process.env,
      ...(this.commandOverride?.env ?? {}),
    };

    if (config.tunnelMode === "quick") {
      if (config.noTlsVerify) {
        args.push("--no-tls-verify");
      }
      args.push("--url", config.originUrl);
    } else if (config.tunnelMode === "token") {
      // Never pass tunnel tokens on the command line (visible to ps/Task Manager); use TUNNEL_TOKEN env.
      spawnEnv.TUNNEL_TOKEN = config.tunnelToken;
      args.push("run");
    } else {
      runtimeConfigPath = await writeRuntimeConfig(this.runtimeDir, config);
      args.push("--config", runtimeConfigPath, "run", config.tunnelId);
    }

    onLog(
      "info",
      `Spawning cloudflared sidecar (mode=${config.tunnelMode}, metrics=127.0.0.1:${metricsPort}, protocol=${config.protocol})`,
    );

    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: spawnEnv,
    });

    const handle: EngineRunningHandle = {
      engineId: "cloudflared",
      pid: child.pid ?? null,
      metricsPort,
      child,
      runtimeConfigPath,
      publicUrl: null,
      stopping: false,
    };

    let earlyExitMessage: string | null = null;
    let spawnError: Error | null = null;
    let readyConfirmed = false;

    const handleChunk = (chunk: Buffer, defaultLevel: "info" | "warn") => {
      const text = chunk.toString("utf8");
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (config.tunnelMode === "quick" && !handle.publicUrl) {
          const quickUrl = extractTryCloudflareUrl(trimmed);
          if (quickUrl) {
            handle.publicUrl = quickUrl;
            onPublicUrl?.(quickUrl);
            onLog("info", `Quick Tunnel public URL assigned: ${quickUrl}`);
          }
        }
        onLog(defaultLevel, trimmed);
      }
    };

    child.stdout?.on("data", (chunk: Buffer) => handleChunk(chunk, "info"));
    child.stderr?.on("data", (chunk: Buffer) => handleChunk(chunk, "info"));

    child.on("error", (err) => {
      spawnError = err;
      onLog("error", `Failed to launch cloudflared process: ${err.message}`);
    });

    child.on("exit", (code, signal) => {
      const msg = `cloudflared exited (code=${code ?? "null"}, signal=${signal ?? "null"})`;
      if (!readyConfirmed) {
        earlyExitMessage = msg;
      }
      if (!handle.stopping && readyConfirmed) {
        onLog("error", `Unexpected sidecar termination: ${msg}`);
        onUnexpectedExit(code, signal);
      }
    });

    // Wait for /ready == 200 on local metrics endpoint (and TryCloudflare URL in quick mode)
    const deadline = Date.now() + config.readyTimeoutMs;
    let firstReadyAt: number | null = null;

    while (Date.now() < deadline) {
      if (spawnError) {
        if (runtimeConfigPath) await this.cleanupRuntimeConfig(runtimeConfigPath);
        throw new Error(`Failed to spawn cloudflared: ${(spawnError as Error).message}`);
      }
      if (earlyExitMessage) {
        if (runtimeConfigPath) await this.cleanupRuntimeConfig(runtimeConfigPath);
        throw new Error(`cloudflared exited before becoming ready: ${earlyExitMessage}`);
      }

      const probe = await fetchReady(this.fetchImpl, metricsPort, 1_500);
      if (probe.ok) {
        if (firstReadyAt === null) {
          firstReadyAt = Date.now();
        }
        const needQuickUrl =
          config.tunnelMode === "quick" &&
          !handle.publicUrl &&
          Date.now() - firstReadyAt < 3_000;
        if (!needQuickUrl) {
          readyConfirmed = true;
          onLog("info", `Tunnel ready on 127.0.0.1:${metricsPort} (${probe.latencyMs}ms)`);
          return handle;
        }
      }

      await sleep(this.readyPollIntervalMs);
    }

    // Startup timeout reached — ensure child process is reaped cleanly
    handle.stopping = true;
    await terminateProcessTree(child);
    if (runtimeConfigPath) {
      await this.cleanupRuntimeConfig(runtimeConfigPath);
    }
    throw new Error(
      `Timed out after ${config.readyTimeoutMs}ms waiting for cloudflared /ready on 127.0.0.1:${metricsPort}`,
    );
  }

  async stop(handle: EngineRunningHandle): Promise<void> {
    handle.stopping = true;
    await terminateProcessTree(handle.child);
    if (handle.runtimeConfigPath) {
      await this.cleanupRuntimeConfig(handle.runtimeConfigPath);
    }
  }

  async probeHealth(handle: EngineRunningHandle, timeoutMs = 2_500): Promise<EngineHealthResult> {
    if (handle.child.exitCode !== null || handle.child.signalCode !== null) {
      return {
        ok: false,
        latencyMs: 0,
        detail: `Process exited (code=${handle.child.exitCode})`,
      };
    }
    return fetchReady(this.fetchImpl, handle.metricsPort, timeoutMs);
  }

  private async cleanupRuntimeConfig(filePath: string): Promise<void> {
    await rm(filePath, { force: true }).catch(() => {});
  }
}
