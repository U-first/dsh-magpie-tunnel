import { spawn } from "node:child_process";
import { access, constants, rm } from "node:fs/promises";
import path from "node:path";
import type { BinaryInfo, TunnelConfig } from "../../../shared/types.js";
import { terminateProcessTree } from "../../process-reaper.js";
import { writeRuntimeConfig } from "../cloudflared/config-gen.js";
import type {
  EngineHealthResult,
  EngineRunningHandle,
  EngineStartContext,
  TunnelEngine,
} from "../types.js";

export interface LibcfdEngineOptions {
  binDir: string;
  runtimeDir: string;
  fetchImpl?: typeof fetch;
  readyPollIntervalMs?: number;
}

async function isReadableExecutable(filePath: string): Promise<boolean> {
  if (!filePath) return false;
  try {
    await access(filePath, process.platform === "win32" ? constants.R_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

/**
 * Phase 3 optional micro-kernel sidecar adapter (based on Rust `apersomany/libcfd`).
 *
 * Architectural contract:
 * - Still runs out-of-process as a sidecar (NEVER loaded in-process via N-API) to protect
 *   the DSH host from Rust panics or Tokio runtime hangs.
 * - Accepts `--config <path> --metrics 127.0.0.1:<port>` and serves `GET /ready -> 200`.
 * - Falls back gracefully with clear guidance when the experimental sidecar binary is absent.
 */
export class LibcfdSidecarEngine implements TunnelEngine {
  readonly id = "libcfd" as const;
  readonly displayName = "libcfd Micro-Kernel Sidecar (Phase 3 Experimental)";

  private readonly binDir: string;
  private readonly runtimeDir: string;
  private readonly fetchImpl: typeof fetch;
  private readonly readyPollIntervalMs: number;

  constructor(options: LibcfdEngineOptions) {
    this.binDir = options.binDir;
    this.runtimeDir = options.runtimeDir;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.readyPollIntervalMs = options.readyPollIntervalMs ?? 200;
  }

  getManagedBinaryPath(): string {
    const name = process.platform === "win32" ? "libcfd-sidecar.exe" : "libcfd-sidecar";
    return path.join(this.binDir, name);
  }

  async inspectBinary(config: TunnelConfig): Promise<BinaryInfo> {
    const managedPath = this.getManagedBinaryPath();
    const customPath = config.libcfdBinaryPath.trim();

    if (customPath && (await isReadableExecutable(customPath))) {
      return {
        engine: "libcfd",
        resolvedPath: customPath,
        source: "custom",
        version: "experimental-sidecar",
        managedPath,
        platformAsset: null,
      };
    }

    if (await isReadableExecutable(managedPath)) {
      return {
        engine: "libcfd",
        resolvedPath: managedPath,
        source: "managed",
        version: "experimental-sidecar",
        managedPath,
        platformAsset: null,
      };
    }

    return {
      engine: "libcfd",
      resolvedPath: null,
      source: "missing",
      version: null,
      managedPath,
      platformAsset: null,
    };
  }

  async start(ctx: EngineStartContext): Promise<EngineRunningHandle> {
    const bin = await this.inspectBinary(ctx.config);
    if (!bin.resolvedPath) {
      throw new Error(
        `Phase 3 libcfd sidecar binary not found at "${bin.managedPath}". ` +
          `Switch engine to "cloudflared" (recommended) or configure libcfdBinaryPath with a compiled libcfd-sidecar executable.`,
      );
    }

    const runtimeConfigPath = await writeRuntimeConfig(this.runtimeDir, ctx.config);
    const args = [
      "--config",
      runtimeConfigPath,
      "--metrics",
      `127.0.0.1:${ctx.metricsPort}`,
      "--protocol",
      ctx.config.protocol,
    ];

    ctx.onLog("info", `Spawning experimental libcfd sidecar (metrics=127.0.0.1:${ctx.metricsPort})`);

    const child = spawn(bin.resolvedPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    const handle: EngineRunningHandle = {
      engineId: "libcfd",
      pid: child.pid ?? null,
      metricsPort: ctx.metricsPort,
      child,
      runtimeConfigPath,
      stopping: false,
    };

    let earlyExit: string | null = null;
    let readyConfirmed = false;

    const logChunk = (buf: Buffer) => {
      for (const line of buf.toString("utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed) ctx.onLog("info", trimmed);
      }
    };
    child.stdout?.on("data", logChunk);
    child.stderr?.on("data", logChunk);

    child.on("exit", (code, signal) => {
      const msg = `libcfd-sidecar exited (code=${code ?? "null"}, signal=${signal ?? "null"})`;
      if (!readyConfirmed) earlyExit = msg;
      if (!handle.stopping && readyConfirmed) {
        ctx.onLog("error", msg);
        ctx.onUnexpectedExit(code, signal);
      }
    });

    const deadline = Date.now() + ctx.config.readyTimeoutMs;
    while (Date.now() < deadline) {
      if (earlyExit) {
        await rm(runtimeConfigPath, { force: true }).catch(() => {});
        throw new Error(`libcfd-sidecar failed during startup: ${earlyExit}`);
      }
      const probe = await this.probeHealth(handle, 1_500);
      if (probe.ok) {
        readyConfirmed = true;
        ctx.onLog("info", `libcfd sidecar ready (${probe.latencyMs}ms)`);
        return handle;
      }
      await sleep(this.readyPollIntervalMs);
    }

    handle.stopping = true;
    await terminateProcessTree(child);
    await rm(runtimeConfigPath, { force: true }).catch(() => {});
    throw new Error(`Timed out waiting for libcfd-sidecar /ready on 127.0.0.1:${ctx.metricsPort}`);
  }

  async stop(handle: EngineRunningHandle): Promise<void> {
    handle.stopping = true;
    await terminateProcessTree(handle.child);
    if (handle.runtimeConfigPath) {
      await rm(handle.runtimeConfigPath, { force: true }).catch(() => {});
    }
  }

  async probeHealth(handle: EngineRunningHandle, timeoutMs = 2_500): Promise<EngineHealthResult> {
    if (handle.child.exitCode !== null || handle.child.signalCode !== null) {
      return { ok: false, latencyMs: 0, detail: `Process exited (code=${handle.child.exitCode})` };
    }
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    try {
      const res = await this.fetchImpl(`http://127.0.0.1:${handle.metricsPort}/ready`, {
        method: "GET",
        signal: controller.signal,
      });
      return {
        ok: res.ok,
        latencyMs: Date.now() - start,
        detail: `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        detail: err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
