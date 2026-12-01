import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import { redactSensitive } from "../../../shared/redact.js";
import type { BinaryInfo, DownloadProgress, LogLevel, TunnelConfig } from "../../../shared/types.js";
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
 * Supports both production modes:
 * - `named`: local credentials JSON + isolated runtime `config.yml` (default)
 * - `token`: remote-managed Cloudflare Dashboard tunnel (`TUNNEL_TOKEN` env var)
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
    const { config, metricsPort, onLog, onUnexpectedExit } = ctx;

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

    if (config.tunnelMode === "token") {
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
      stopping: false,
    };

    let earlyExitMessage: string | null = null;
    let spawnError: Error | null = null;
    let readyConfirmed = false;
    let lastErrorLine: string | null = null;
    let lastOutputLine: string | null = null;
    let stdoutRemainder = "";
    let stderrRemainder = "";

    const classifyLine = (line: string): LogLevel => {
      if (/\b(?:ERR|FTL)\b|\bfailed\b|\berror\b/i.test(line)) return "error";
      if (/\bWRN\b|\bwarn(?:ing)?\b/i.test(line)) return "warn";
      return "info";
    };

    const recordLine = (rawLine: string) => {
      const trimmed = rawLine.trim();
      if (!trimmed) return;
      const level = classifyLine(trimmed);
      lastOutputLine = trimmed;
      if (level === "error") {
        lastErrorLine = trimmed;
      }
      onLog(level, trimmed);
    };

    const feedChunk = (chunk: Buffer, stream: "stdout" | "stderr") => {
      const combined = (stream === "stdout" ? stdoutRemainder : stderrRemainder) + chunk.toString("utf8");
      const lines = combined.split(/\r?\n/);
      const remainder = lines.pop() ?? "";
      if (stream === "stdout") {
        stdoutRemainder = remainder;
      } else {
        stderrRemainder = remainder;
      }
      for (const line of lines) {
        recordLine(line);
      }
    };

    const flushRemainders = () => {
      if (stdoutRemainder.trim()) {
        recordLine(stdoutRemainder);
        stdoutRemainder = "";
      }
      if (stderrRemainder.trim()) {
        recordLine(stderrRemainder);
        stderrRemainder = "";
      }
    };

    child.stdout?.on("data", (chunk: Buffer) => feedChunk(chunk, "stdout"));
    child.stderr?.on("data", (chunk: Buffer) => feedChunk(chunk, "stderr"));

    child.on("error", (err) => {
      spawnError = err;
      onLog("error", `Failed to launch cloudflared process: ${err.message}`);
    });

    // Use `close` instead of `exit` so all stdout/stderr chunks are flushed before capturing error details.
    child.on("close", (code, signal) => {
      flushRemainders();
      const baseMsg = `cloudflared exited (code=${code ?? "null"}, signal=${signal ?? "null"})`;
      const reasonRaw = lastErrorLine ?? lastOutputLine;
      const reason = reasonRaw ? redactSensitive(reasonRaw) : undefined;
      if (!readyConfirmed) {
        earlyExitMessage = reason ? `${baseMsg}: ${reason}` : baseMsg;
      }
      if (!handle.stopping && readyConfirmed) {
        onLog(
          "error",
          reason
            ? `Unexpected sidecar termination: ${baseMsg} — ${reason}`
            : `Unexpected sidecar termination: ${baseMsg}`,
        );
        onUnexpectedExit(code, signal, reason);
      }
    });

    // Wait for /ready == 200 on local metrics endpoint
    const deadline = Date.now() + config.readyTimeoutMs;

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
        readyConfirmed = true;
        onLog("info", `Tunnel ready on 127.0.0.1:${metricsPort} (${probe.latencyMs}ms)`);
        return handle;
      }

      await sleep(this.readyPollIntervalMs);
    }

    // Startup timeout reached — ensure child process is reaped cleanly
    handle.stopping = true;
    await terminateProcessTree(child);
    flushRemainders();
    if (runtimeConfigPath) {
      await this.cleanupRuntimeConfig(runtimeConfigPath);
    }
    const reasonRaw = lastErrorLine ?? lastOutputLine;
    const reasonSuffix = reasonRaw ? ` (last output: ${redactSensitive(reasonRaw)})` : "";
    throw new Error(
      `Timed out after ${config.readyTimeoutMs}ms waiting for cloudflared /ready on 127.0.0.1:${metricsPort}${reasonSuffix}`,
    );
  }

  async stop(handle: EngineRunningHandle): Promise<void> {
    handle.stopping = true;
    if (handle.child) {
      await terminateProcessTree(handle.child);
    }
    if (handle.runtimeConfigPath) {
      await this.cleanupRuntimeConfig(handle.runtimeConfigPath);
    }
  }

  async probeHealth(handle: EngineRunningHandle, timeoutMs = 2_500): Promise<EngineHealthResult> {
    if (!handle.child) {
      return { ok: false, latencyMs: 0, detail: "Missing cloudflared child process handle" };
    }
    if (handle.child.exitCode !== null || handle.child.signalCode !== null) {
      return {
        ok: false,
        latencyMs: 0,
        detail: `Process exited (code=${handle.child.exitCode})`,
      };
    }
    if (handle.metricsPort === null) {
      return { ok: false, latencyMs: 0, detail: "Missing cloudflared metrics port" };
    }
    return fetchReady(this.fetchImpl, handle.metricsPort, timeoutMs);
  }

  private async cleanupRuntimeConfig(filePath: string): Promise<void> {
    await rm(filePath, { force: true }).catch(() => {});
  }
}
