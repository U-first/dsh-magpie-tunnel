import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { access, chmod, constants, copyFile, mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { BinaryInfo, DownloadProgress, TunnelConfig } from "../../../shared/types.js";

export const CLOUDFLARED_LATEST_RELEASE_API =
  "https://api.github.com/repos/cloudflare/cloudflared/releases/latest";

export const CLOUDFLARED_DIRECT_DOWNLOAD_BASE =
  "https://github.com/cloudflare/cloudflared/releases/latest/download";

export interface PlatformAssetSpec {
  assetName: string;
  binaryName: string;
  isTarGz: boolean;
}

/**
 * Maps Node.js process.platform + process.arch to the official cloudflared GitHub Release asset.
 */
export function resolvePlatformAsset(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): PlatformAssetSpec | null {
  if (platform === "win32") {
    if (arch === "x64" || arch === "arm64") {
      return {
        assetName: "cloudflared-windows-amd64.exe",
        binaryName: "cloudflared.exe",
        isTarGz: false,
      };
    }
    if (arch === "ia32") {
      return {
        assetName: "cloudflared-windows-386.exe",
        binaryName: "cloudflared.exe",
        isTarGz: false,
      };
    }
    return null;
  }

  if (platform === "darwin") {
    if (arch === "arm64") {
      return {
        assetName: "cloudflared-darwin-arm64.tgz",
        binaryName: "cloudflared",
        isTarGz: true,
      };
    }
    if (arch === "x64") {
      return {
        assetName: "cloudflared-darwin-amd64.tgz",
        binaryName: "cloudflared",
        isTarGz: true,
      };
    }
    return null;
  }

  if (platform === "linux") {
    if (arch === "x64") {
      return {
        assetName: "cloudflared-linux-amd64",
        binaryName: "cloudflared",
        isTarGz: false,
      };
    }
    if (arch === "arm64") {
      return {
        assetName: "cloudflared-linux-arm64",
        binaryName: "cloudflared",
        isTarGz: false,
      };
    }
    return null;
  }

  return null;
}

/**
 * Extracts the expected SHA-256 hex digest for `assetName` from a cloudflared GitHub Release body.
 * Official release notes list lines such as:
 *   `cloudflared-windows-amd64.exe: 0123abcd...`
 * or standard checksum format:
 *   `0123abcd...  cloudflared-windows-amd64.exe`
 */
export function parseSha256FromReleaseBody(body: string, assetName: string): string | null {
  if (!body || !assetName) return null;
  const escaped = assetName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const colonPattern = new RegExp(`(?:^|\\s)${escaped}\\s*[:=]\\s*([a-f0-9]{64})\\b`, "im");
  const colonMatch = body.match(colonPattern);
  if (colonMatch?.[1]) {
    return colonMatch[1].toLowerCase();
  }

  const shaFirstPattern = new RegExp(`\\b([a-f0-9]{64})\\s+\\*?${escaped}(?:\\s|$)`, "im");
  const shaFirstMatch = body.match(shaFirstPattern);
  if (shaFirstMatch?.[1]) {
    return shaFirstMatch[1].toLowerCase();
  }

  return null;
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

async function isExecutableFile(
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  if (!filePath) return false;
  try {
    await access(filePath, platform === "win32" ? constants.R_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function execCapture(file: string, args: string[], timeoutMs = 3_000): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        resolve(null);
        return;
      }
      resolve(`${stdout ?? ""}${stderr ?? ""}`.trim());
    });
  });
}

async function findSystemCloudflared(): Promise<string | null> {
  const lookupCmd = process.platform === "win32" ? "where" : "which";
  const found = await execCapture(lookupCmd, ["cloudflared"], 2_500);
  if (found) {
    const firstLine = found
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (firstLine && (await isExecutableFile(firstLine))) {
      return firstLine;
    }
  }

  if (process.platform === "win32") {
    const windowsDefaults = [
      "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe",
      "C:\\Program Files\\cloudflared\\cloudflared.exe",
    ];
    for (const candidate of windowsDefaults) {
      if (await isExecutableFile(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

async function probeCloudflaredVersion(binaryPath: string): Promise<string | null> {
  const out = await execCapture(binaryPath, ["--version"], 3_000);
  if (!out) return null;
  const match = out.match(/cloudflared\s+version\s+([^\s(]+)/i);
  return match?.[1] ?? out.split(/\r?\n/, 1)[0]?.trim() ?? null;
}

export interface BinaryManagerOptions {
  binDir: string;
  platform?: NodeJS.Platform;
  arch?: string;
  fetchImpl?: typeof fetch;
  releaseApiUrl?: string;
  directDownloadBase?: string;
  systemFinder?: () => Promise<string | null>;
  versionProber?: (binPath: string) => Promise<string | null>;
}

/**
 * Manages cloudflared binary discovery and zero-residue private installation
 * under `~/.dsh/magpie-tunnel/bin/`.
 */
export class CloudflaredBinaryManager {
  private readonly binDir: string;
  private readonly platform: NodeJS.Platform;
  private readonly arch: string;
  private readonly fetchImpl: typeof fetch;
  private readonly releaseApiUrl: string;
  private readonly directDownloadBase: string;
  private readonly systemFinder: () => Promise<string | null>;
  private readonly versionProber: (binPath: string) => Promise<string | null>;

  constructor(options: BinaryManagerOptions) {
    this.binDir = options.binDir;
    this.platform = options.platform ?? process.platform;
    this.arch = options.arch ?? process.arch;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.releaseApiUrl = options.releaseApiUrl ?? CLOUDFLARED_LATEST_RELEASE_API;
    this.directDownloadBase = options.directDownloadBase ?? CLOUDFLARED_DIRECT_DOWNLOAD_BASE;
    this.systemFinder = options.systemFinder ?? findSystemCloudflared;
    this.versionProber = options.versionProber ?? probeCloudflaredVersion;
  }

  getPlatformAsset(): PlatformAssetSpec | null {
    return resolvePlatformAsset(this.platform, this.arch);
  }

  getManagedBinaryPath(): string {
    const asset = this.getPlatformAsset();
    const binaryName =
      asset?.binaryName ?? (this.platform === "win32" ? "cloudflared.exe" : "cloudflared");
    return path.join(this.binDir, binaryName);
  }

  async inspect(config: TunnelConfig): Promise<BinaryInfo> {
    const asset = this.getPlatformAsset();
    const managedPath = this.getManagedBinaryPath();

    // 1. Explicit custom binary path takes precedence if set
    if (config.customBinaryPath.trim()) {
      const customPath = config.customBinaryPath.trim();
      if (await isExecutableFile(customPath, this.platform)) {
        return {
          engine: "cloudflared",
          resolvedPath: customPath,
          source: "custom",
          version: await this.versionProber(customPath),
          managedPath,
          platformAsset: asset?.assetName ?? null,
        };
      }
    }

    // 2. Managed private binary (auto or managed strategy)
    if (config.binaryStrategy === "auto" || config.binaryStrategy === "managed") {
      if (await isExecutableFile(managedPath, this.platform)) {
        return {
          engine: "cloudflared",
          resolvedPath: managedPath,
          source: "managed",
          version: await this.versionProber(managedPath),
          managedPath,
          platformAsset: asset?.assetName ?? null,
        };
      }
    }

    // 3. System binary (auto or system strategy)
    if (config.binaryStrategy === "auto" || config.binaryStrategy === "system") {
      const sysPath = await this.systemFinder();
      if (sysPath) {
        return {
          engine: "cloudflared",
          resolvedPath: sysPath,
          source: "system",
          version: await this.versionProber(sysPath),
          managedPath,
          platformAsset: asset?.assetName ?? null,
        };
      }
    }

    return {
      engine: "cloudflared",
      resolvedPath: null,
      source: "missing",
      version: null,
      managedPath,
      platformAsset: asset?.assetName ?? null,
    };
  }

  /**
   * Resolves download URL + optional SHA-256 digest from GitHub Releases API,
   * automatically falling back to GitHub's direct `releases/latest/download/<asset>`
   * URL if the unauthenticated API is rate-limited (HTTP 403/429) or unreachable.
   */
  private async resolveDownloadTarget(
    assetSpec: PlatformAssetSpec,
    signal?: AbortSignal,
  ): Promise<{
    downloadUrl: string;
    expectedSha256: string | null;
    expectedSize: number | null;
    tagName: string | null;
    usedDirectFallback: boolean;
  }> {
    const directUrl = `${this.directDownloadBase.replace(/\/$/, "")}/${assetSpec.assetName}`;

    try {
      const releaseRes = await this.fetchImpl(this.releaseApiUrl, {
        headers: {
          accept: "application/vnd.github+json",
          "user-agent": "dsh-magpie-tunnel",
        },
        signal,
      });

      if (releaseRes.ok) {
        const releaseJson = (await releaseRes.json()) as {
          tag_name?: string;
          body?: string;
          assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
        };
        const matchedAsset = releaseJson.assets?.find((a) => a.name === assetSpec.assetName);
        if (matchedAsset?.browser_download_url) {
          return {
            downloadUrl: matchedAsset.browser_download_url,
            expectedSha256: parseSha256FromReleaseBody(
              releaseJson.body ?? "",
              assetSpec.assetName,
            ),
            expectedSize: matchedAsset.size ?? null,
            tagName: releaseJson.tag_name ?? null,
            usedDirectFallback: false,
          };
        }
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
        throw err;
      }
      // Fall through to direct GitHub release asset download URL.
    }

    return {
      downloadUrl: directUrl,
      expectedSha256: null,
      expectedSize: null,
      tagName: null,
      usedDirectFallback: true,
    };
  }

  /**
   * Downloads the official cloudflared binary for the current OS/arch into the plugin's
   * private `bin/` directory, verifies its SHA-256 digest when provided by the GitHub Release,
   * and atomically swaps it into place.
   */
  async installManaged(
    onProgress?: (progress: DownloadProgress) => void,
    signal?: AbortSignal,
  ): Promise<BinaryInfo> {
    const assetSpec = this.getPlatformAsset();
    if (!assetSpec) {
      throw new Error(
        `Unsupported platform/arch for automatic cloudflared download: ${this.platform}/${this.arch}`,
      );
    }

    const emit = (partial: Omit<DownloadProgress, "updatedAt">) => {
      onProgress?.({ ...partial, updatedAt: Date.now() });
    };

    emit({
      state: "downloading",
      bytesReceived: 0,
      bytesTotal: null,
      percent: 0,
      assetName: assetSpec.assetName,
      message: "Fetching latest cloudflared release metadata...",
    });

    await mkdir(this.binDir, { recursive: true, mode: 0o700 });
    const tmpDownloadPath = path.join(
      this.binDir,
      `${assetSpec.assetName}.download.${Date.now()}`,
    );

    try {
      const target = await this.resolveDownloadTarget(assetSpec, signal);
      if (target.usedDirectFallback) {
        emit({
          state: "downloading",
          bytesReceived: 0,
          bytesTotal: null,
          percent: 0,
          assetName: assetSpec.assetName,
          message: `GitHub API unavailable — downloading ${assetSpec.assetName} directly...`,
        });
      }

      const binRes = await this.fetchImpl(target.downloadUrl, {
        headers: { "user-agent": "dsh-magpie-tunnel" },
        redirect: "follow",
        signal,
      });
      if (!binRes.ok || !binRes.body) {
        throw new Error(`Failed to download ${assetSpec.assetName} (HTTP ${binRes.status})`);
      }

      const contentLengthHeader = binRes.headers.get("content-length");
      const bytesTotal =
        contentLengthHeader && Number.isFinite(Number(contentLengthHeader))
          ? Number(contentLengthHeader)
          : target.expectedSize;

      const writer = createWriteStream(tmpDownloadPath);
      const reader = binRes.body.getReader();
      let bytesReceived = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (signal?.aborted) {
            throw new Error("Download cancelled");
          }
          bytesReceived += value.byteLength;
          await new Promise<void>((resolve, reject) => {
            writer.write(Buffer.from(value), (err) => (err ? reject(err) : resolve()));
          });
          const percent =
            bytesTotal && bytesTotal > 0
              ? Math.min(100, Math.round((bytesReceived / bytesTotal) * 100))
              : null;
          emit({
            state: "downloading",
            bytesReceived,
            bytesTotal,
            percent,
            assetName: assetSpec.assetName,
            message: `Downloading ${assetSpec.assetName}...`,
          });
        }
        await new Promise<void>((resolve, reject) => {
          writer.end((err?: Error | null) => (err ? reject(err) : resolve()));
        });
      } catch (err) {
        writer.destroy();
        throw err;
      }

      // Verify SHA-256 checksum if published in release metadata
      emit({
        state: "verifying",
        bytesReceived,
        bytesTotal,
        percent: 100,
        assetName: assetSpec.assetName,
        message: target.expectedSha256
          ? "Verifying SHA-256 checksum..."
          : "Finalizing downloaded binary...",
      });

      if (target.expectedSha256) {
        const actualSha256 = await computeFileSha256(tmpDownloadPath);
        if (actualSha256 !== target.expectedSha256) {
          throw new Error(
            `SHA-256 mismatch for ${assetSpec.assetName}: expected ${target.expectedSha256}, got ${actualSha256}`,
          );
        }
      }

      const managedPath = this.getManagedBinaryPath();

      if (assetSpec.isTarGz) {
        const extractRes = await execCapture(
          "tar",
          ["-xzf", tmpDownloadPath, "-C", this.binDir],
          15_000,
        );
        if (extractRes === null) {
          throw new Error(`Failed to extract ${assetSpec.assetName} via tar`);
        }
        await rm(tmpDownloadPath, { force: true });
      } else {
        await rm(managedPath, { force: true }).catch(() => {});
        try {
          await rename(tmpDownloadPath, managedPath);
        } catch {
          await copyFile(tmpDownloadPath, managedPath);
          await rm(tmpDownloadPath, { force: true }).catch(() => {});
        }
      }

      if (this.platform !== "win32") {
        await chmod(managedPath, 0o755);
      }

      const version = (await this.versionProber(managedPath)) ?? target.tagName ?? null;
      emit({
        state: "done",
        bytesReceived,
        bytesTotal,
        percent: 100,
        assetName: assetSpec.assetName,
        message: `Installed cloudflared ${version ?? ""}`.trim(),
      });

      return {
        engine: "cloudflared",
        resolvedPath: managedPath,
        source: "managed",
        version,
        managedPath,
        platformAsset: assetSpec.assetName,
      };
    } catch (err) {
      await rm(tmpDownloadPath, { force: true }).catch(() => {});
      const isAbort =
        signal?.aborted || (err instanceof Error && err.name === "AbortError");
      emit({
        state: isAbort ? "cancelled" : "error",
        bytesReceived: 0,
        bytesTotal: null,
        percent: null,
        assetName: assetSpec.assetName,
        message: isAbort
          ? "Download cancelled by user"
          : err instanceof Error
            ? err.message
            : String(err),
      });
      throw err;
    }
  }
}
