import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { access, chmod, constants, mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { redactSensitive } from "../../../shared/redact.js";
import type { BinaryInfo, DownloadProgress, LogLevel, TunnelConfig } from "../../../shared/types.js";
import { terminateProcessTree } from "../../process-reaper.js";
import { computeFileSha256, parseSha256FromReleaseBody } from "../cloudflared/binary-manager.js";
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

export function resolveLibcfdPlatformAsset(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string | null {
  if (platform === "win32" && (arch === "x64" || arch === "arm64")) {
    return "libcfd-sidecar-windows-amd64.exe";
  }
  if (platform === "darwin" && arch === "arm64") {
    return "libcfd-sidecar-darwin-arm64";
  }
  if (platform === "darwin" && arch === "x64") {
    return "libcfd-sidecar-darwin-amd64";
  }
  if (platform === "linux" && arch === "x64") {
    return "libcfd-sidecar-linux-amd64";
  }
  if (platform === "linux" && arch === "arm64") {
    return "libcfd-sidecar-linux-arm64";
  }
  return null;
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
 * - Always runs out-of-process as a sidecar (NEVER loaded in-process via N-API) to protect
 *   the DSH host from Rust panics or Tokio runtime hangs.
 * - Accepts `--config <path> --metrics 127.0.0.1:<port>` (named) or `TUNNEL_TOKEN` env (token),
 *   and serves `GET /ready -> 200`.
 * - Optionally downloads prebuilt releases when `config.libcfdReleaseUrl` points to a GitHub
 *   Releases API endpoint containing platform assets.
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
    const platformAsset = resolveLibcfdPlatformAsset();

    if (customPath && (await isReadableExecutable(customPath))) {
      return {
        engine: "libcfd",
        resolvedPath: customPath,
        source: "custom",
        version: "experimental-sidecar",
        managedPath,
        platformAsset,
      };
    }

    if (await isReadableExecutable(managedPath)) {
      return {
        engine: "libcfd",
        resolvedPath: managedPath,
        source: "managed",
        version: "experimental-sidecar",
        managedPath,
        platformAsset,
      };
    }

    return {
      engine: "libcfd",
      resolvedPath: null,
      source: "missing",
      version: null,
      managedPath,
      platformAsset,
    };
  }

  async installManagedBinary(
    onProgress: (progress: DownloadProgress) => void,
    signal?: AbortSignal,
    config?: TunnelConfig,
  ): Promise<BinaryInfo> {
    const releaseUrl = config?.libcfdReleaseUrl?.trim();
    const assetName = resolveLibcfdPlatformAsset();
    if (!releaseUrl) {
      throw new Error(
        `No libcfd release URL configured. Switch engine to "cloudflared" for automatic zero-install provisioning, or configure libcfdReleaseUrl / libcfdBinaryPath.`,
      );
    }
    if (!assetName) {
      throw new Error(`Unsupported platform for libcfd-sidecar: ${process.platform}/${process.arch}`);
    }

    const emit = (partial: Omit<DownloadProgress, "updatedAt">) => {
      onProgress({ ...partial, updatedAt: Date.now() });
    };

    emit({
      state: "downloading",
      bytesReceived: 0,
      bytesTotal: null,
      percent: 0,
      assetName,
      message: `Fetching libcfd release metadata...`,
    });

    const metaRes = await this.fetchImpl(releaseUrl, {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "dsh-magpie-tunnel",
      },
      signal,
    });
    if (!metaRes.ok) {
      throw new Error(`Failed to fetch libcfd release metadata (HTTP ${metaRes.status})`);
    }
    const meta = (await metaRes.json()) as {
      tag_name?: string;
      body?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
    };
    const asset = meta.assets?.find((a) => a.name === assetName);
    if (!asset?.browser_download_url) {
      throw new Error(`Asset "${assetName}" not found in libcfd release`);
    }
    const expectedSha256 = parseSha256FromReleaseBody(meta.body ?? "", assetName);

    await mkdir(this.binDir, { recursive: true, mode: 0o700 });
    const tmpPath = path.join(this.binDir, `${assetName}.download.${Date.now()}`);
    const managedPath = this.getManagedBinaryPath();

    try {
      const binRes = await this.fetchImpl(asset.browser_download_url, {
        headers: { "user-agent": "dsh-magpie-tunnel" },
        signal,
      });
      if (!binRes.ok || !binRes.body) {
        throw new Error(`Failed to download ${assetName} (HTTP ${binRes.status})`);
      }

      const contentLen = binRes.headers.get("content-length");
      const bytesTotal =
        contentLen && Number.isFinite(Number(contentLen)) ? Number(contentLen) : (asset.size ?? null);
      const writer = createWriteStream(tmpPath);
      const reader = binRes.body.getReader();
      let bytesReceived = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (signal?.aborted) throw new Error("Download cancelled");
          bytesReceived += value.byteLength;
          await new Promise<void>((resolve, reject) => {
            writer.write(Buffer.from(value), (err) => (err ? reject(err) : resolve()));
          });
          emit({
            state: "downloading",
            bytesReceived,
            bytesTotal,
            percent:
              bytesTotal && bytesTotal > 0
                ? Math.min(100, Math.round((bytesReceived / bytesTotal) * 100))
                : null,
            assetName,
            message: `Downloading ${assetName}...`,
          });
        }
        await new Promise<void>((resolve, reject) => {
          writer.end((err?: Error | null) => (err ? reject(err) : resolve()));
        });
      } catch (err) {
        writer.destroy();
        throw err;
      }

      emit({
        state: "verifying",
        bytesReceived,
        bytesTotal,
        percent: 100,
        assetName,
        message: expectedSha256 ? "Verifying SHA-256 checksum..." : "Finalizing libcfd binary...",
      });

      if (expectedSha256) {
        const actualSha = await computeFileSha256(tmpPath);
        if (actualSha !== expectedSha256) {
          throw new Error(
            `SHA-256 mismatch for ${assetName}: expected ${expectedSha256}, got ${actualSha}`,
          );
        }
      }

      await rm(managedPath, { force: true }).catch(() => {});
      await rename(tmpPath, managedPath);
      if (process.platform !== "win32") {
        await chmod(managedPath, 0o755);
      }

      const version = meta.tag_name ?? "experimental-sidecar";
      emit({
        state: "done",
        bytesReceived,
        bytesTotal,
        percent: 100,
        assetName,
        message: `Installed libcfd-sidecar ${version}`,
      });

      return {
        engine: "libcfd",
        resolvedPath: managedPath,
        source: "managed",
        version,
        managedPath,
        platformAsset: assetName,
      };
    } catch (err) {
      await rm(tmpPath, { force: true }).catch(() => {});
      const isAbort = signal?.aborted || (err instanceof Error && err.name === "AbortError");
      emit({
        state: isAbort ? "cancelled" : "error",
        bytesReceived: 0,
        bytesTotal: null,
        percent: null,
        assetName,
        message: isAbort
          ? "Download cancelled by user"
          : err instanceof Error
            ? err.message
            : String(err),
      });
      throw err;
    }
  }

  async start(ctx: EngineStartContext): Promise<EngineRunningHandle> {
    const bin = await this.inspectBinary(ctx.config);
    if (!bin.resolvedPath) {
      throw new Error(
        `Phase 3 libcfd sidecar binary not found at "${bin.managedPath}". ` +
          `Switch engine to "cloudflared" (recommended) or configure libcfdBinaryPath with a compiled libcfd-sidecar executable.`,
      );
    }

    let runtimeConfigPath: string | undefined;
    const args = ["--metrics", `127.0.0.1:${ctx.metricsPort}`, "--protocol", ctx.config.protocol];
    const env: NodeJS.ProcessEnv = { ...process.env };

    if (ctx.config.tunnelMode === "token") {
      env.TUNNEL_TOKEN = ctx.config.tunnelToken;
    } else {
      runtimeConfigPath = await writeRuntimeConfig(this.runtimeDir, ctx.config);
      args.unshift("--config", runtimeConfigPath);
    }

    ctx.onLog("info", `Spawning experimental libcfd sidecar (mode=${ctx.config.tunnelMode}, metrics=127.0.0.1:${ctx.metricsPort})`);

    const child = spawn(bin.resolvedPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env,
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
    let lastErrorLine: string | null = null;
    let lastOutputLine: string | null = null;

    const logChunk = (buf: Buffer) => {
      for (const line of buf.toString("utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const level: LogLevel = /\b(?:ERR|FTL)\b|\bfailed\b|\berror\b/i.test(trimmed)
          ? "error"
          : /\bWRN\b|\bwarn(?:ing)?\b/i.test(trimmed)
            ? "warn"
            : "info";
        lastOutputLine = trimmed;
        if (level === "error") lastErrorLine = trimmed;
        ctx.onLog(level, trimmed);
      }
    };
    child.stdout?.on("data", logChunk);
    child.stderr?.on("data", logChunk);

    child.on("close", (code, signal) => {
      const baseMsg = `libcfd-sidecar exited (code=${code ?? "null"}, signal=${signal ?? "null"})`;
      const reasonRaw = lastErrorLine ?? lastOutputLine;
      const reason = reasonRaw ? redactSensitive(reasonRaw) : undefined;
      if (!readyConfirmed) earlyExit = reason ? `${baseMsg}: ${reason}` : baseMsg;
      if (!handle.stopping && readyConfirmed) {
        ctx.onLog("error", reason ? `${baseMsg} — ${reason}` : baseMsg);
        ctx.onUnexpectedExit(code, signal, reason);
      }
    });

    const deadline = Date.now() + ctx.config.readyTimeoutMs;
    while (Date.now() < deadline) {
      if (earlyExit) {
        if (runtimeConfigPath) await rm(runtimeConfigPath, { force: true }).catch(() => {});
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
    if (runtimeConfigPath) await rm(runtimeConfigPath, { force: true }).catch(() => {});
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
