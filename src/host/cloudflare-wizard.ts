import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import { access, chmod, constants, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createIdleCloudflareAuthStatus } from "../shared/defaults.js";
import { redactSensitive } from "../shared/redact.js";
import type {
  CloudflareAuthStatus,
  DomainProvisionRequest,
  DomainProvisionResult,
  LogLevel,
} from "../shared/types.js";
import {
  extractCloudflareLoginUrl,
  isValidHostname,
  normalizeHostname,
  sanitizeTunnelName,
} from "../shared/validation.js";
import type { PluginPaths } from "./paths.js";

const LOGIN_TIMEOUT_MS = 5 * 60 * 1_000;
const COMMAND_TIMEOUT_MS = 45_000;

export interface CommandExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface CloudflareWizardOptions {
  paths: PluginPaths;
  systemCertPath?: string;
  spawnImpl?: typeof spawn;
  execCommand?: (
    binaryPath: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    timeoutMs: number,
  ) => Promise<CommandExecResult>;
}

async function fileReadable(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function defaultExecCommand(
  binaryPath: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<CommandExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, args, {
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
      reject(new Error(`cloudflared command timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    child.once("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    child.once("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
      });
    });
  });
}

function buildIsolatedEnv(authDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: authDir,
    USERPROFILE: authDir,
  };
  delete env.TUNNEL_ORIGIN_CERT;
  delete env.CLOUDFLARED_ORIGINCERT;
  return env;
}

/**
 * Self-contained Cloudflare Named Tunnel onboarding wizard for new users with zero local
 * `~/.cloudflared` configuration:
 *   1. Isolated browser OAuth (`cloudflared tunnel login` into `~/.dsh/magpie-tunnel/auth`)
 *   2. One-click Named Tunnel creation (`tunnel create --credentials-file`) inside plugin dataDir
 *   3. Automatic Cloudflare DNS CNAME binding (`tunnel route dns --overwrite-dns`)
 */
export class CloudflareWizard {
  private readonly paths: PluginPaths;
  private readonly systemCertPath: string;
  private readonly spawnImpl: typeof spawn;
  private readonly execCommand: NonNullable<CloudflareWizardOptions["execCommand"]>;

  private loginChild: ChildProcess | null = null;
  private loginTimer: NodeJS.Timeout | null = null;
  private authStatus: CloudflareAuthStatus = createIdleCloudflareAuthStatus();

  constructor(options: CloudflareWizardOptions) {
    this.paths = options.paths;
    this.systemCertPath =
      options.systemCertPath ?? path.join(os.homedir(), ".cloudflared", "cert.pem");
    this.spawnImpl = options.spawnImpl ?? spawn;
    this.execCommand = options.execCommand ?? defaultExecCommand;
  }

  private async detectOriginCert(): Promise<{
    source: "plugin" | "system" | "none";
    certPath: string | null;
  }> {
    if (await fileReadable(this.paths.pluginOriginCertPath)) {
      return { source: "plugin", certPath: this.paths.pluginOriginCertPath };
    }
    if (await fileReadable(this.systemCertPath)) {
      return { source: "system", certPath: this.systemCertPath };
    }
    return { source: "none", certPath: null };
  }

  async getAuthStatus(): Promise<CloudflareAuthStatus> {
    if (this.loginChild && !this.loginChild.killed) {
      return { ...this.authStatus };
    }

    const detected = await this.detectOriginCert();
    if (detected.certPath) {
      this.authStatus = {
        phase: "authorized",
        hasOriginCert: true,
        certSource: detected.source,
        certPath: detected.certPath,
        loginUrl: null,
        error: null,
        updatedAt: Date.now(),
      };
    } else if (this.authStatus.phase !== "error") {
      this.authStatus = {
        phase: "idle",
        hasOriginCert: false,
        certSource: "none",
        certPath: null,
        loginUrl: null,
        error: null,
        updatedAt: Date.now(),
      };
    } else {
      this.authStatus = {
        ...this.authStatus,
        hasOriginCert: false,
        certSource: "none",
        certPath: null,
      };
    }

    return { ...this.authStatus };
  }

  /**
   * Starts an isolated `cloudflared tunnel login` flow. Captures the browser authorization URL
   * and writes `cert.pem` into `~/.dsh/magpie-tunnel/auth/.cloudflared/cert.pem`.
   */
  async startLogin(
    binaryPath: string,
    onLog: (level: LogLevel, line: string) => void,
  ): Promise<CloudflareAuthStatus> {
    if (this.loginChild && !this.loginChild.killed) {
      return { ...this.authStatus };
    }

    const isolatedCloudflaredDir = path.dirname(this.paths.pluginOriginCertPath);
    await mkdir(isolatedCloudflaredDir, { recursive: true, mode: 0o700 });

    // Remove stale plugin cert so `cloudflared tunnel login` never aborts with "existing cert".
    await rm(this.paths.pluginOriginCertPath, { force: true }).catch(() => {});

    this.authStatus = {
      phase: "authorizing",
      hasOriginCert: false,
      certSource: "none",
      certPath: null,
      loginUrl: null,
      error: null,
      updatedAt: Date.now(),
    };

    const env = buildIsolatedEnv(this.paths.authDir);
    onLog("info", "Starting isolated Cloudflare browser login (`cloudflared tunnel login`)...");

    const child = this.spawnImpl(binaryPath, ["tunnel", "login"], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    this.loginChild = child;

    let capturedUrlResolve: (() => void) | null = null;
    const urlOrExitPromise = new Promise<void>((resolve) => {
      capturedUrlResolve = resolve;
      const t = setTimeout(resolve, 4_000);
      t.unref?.();
    });

    const handleChunk = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      for (const rawLine of text.split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (!trimmed) continue;
        const loginUrl = extractCloudflareLoginUrl(trimmed);
        if (loginUrl && !this.authStatus.loginUrl) {
          this.authStatus = {
            ...this.authStatus,
            loginUrl,
            updatedAt: Date.now(),
          };
          onLog("info", `Cloudflare authorization URL ready: ${loginUrl}`);
          capturedUrlResolve?.();
        } else if (/error|failed|unable/i.test(trimmed)) {
          onLog("warn", redactSensitive(trimmed));
        }
      }
    };

    child.stdout?.on("data", handleChunk);
    child.stderr?.on("data", handleChunk);

    this.loginTimer = setTimeout(() => {
      if (this.loginChild !== child) return;
      onLog("warn", "Cloudflare browser login timed out after 5 minutes.");
      try {
        child.kill();
      } catch {
        // Ignore kill failure
      }
      this.loginChild = null;
      this.authStatus = {
        phase: "error",
        hasOriginCert: false,
        certSource: "none",
        certPath: null,
        loginUrl: null,
        error: "Cloudflare browser authorization timed out after 5 minutes. Please retry.",
        updatedAt: Date.now(),
      };
    }, LOGIN_TIMEOUT_MS);
    this.loginTimer.unref?.();

    child.once("error", (err) => {
      if (this.loginChild !== child) return;
      this.clearLoginTimer();
      this.loginChild = null;
      const msg = redactSensitive(err.message);
      this.authStatus = {
        phase: "error",
        hasOriginCert: false,
        certSource: "none",
        certPath: null,
        loginUrl: null,
        error: `Failed to launch cloudflared login: ${msg}`,
        updatedAt: Date.now(),
      };
      onLog("error", this.authStatus.error ?? msg);
      capturedUrlResolve?.();
    });

    child.once("exit", (code) => {
      if (this.loginChild !== child) return;
      this.clearLoginTimer();
      this.loginChild = null;
      void fileReadable(this.paths.pluginOriginCertPath).then(async (hasCert) => {
        if (code === 0 && hasCert) {
          if (process.platform !== "win32") {
            await chmod(this.paths.pluginOriginCertPath, 0o600).catch(() => {});
          }
          this.authStatus = {
            phase: "authorized",
            hasOriginCert: true,
            certSource: "plugin",
            certPath: this.paths.pluginOriginCertPath,
            loginUrl: null,
            error: null,
            updatedAt: Date.now(),
          };
          onLog(
            "info",
            `Cloudflare domain authorization completed (origin cert saved in plugin data dir).`,
          );
        } else if (this.authStatus.phase === "authorizing") {
          this.authStatus = {
            phase: "error",
            hasOriginCert: false,
            certSource: "none",
            certPath: null,
            loginUrl: null,
            error: `Cloudflare login exited before completing authorization (code=${code ?? "null"}).`,
            updatedAt: Date.now(),
          };
          onLog("warn", this.authStatus.error ?? "Cloudflare login did not complete.");
        }
        capturedUrlResolve?.();
      });
    });

    await urlOrExitPromise;
    return { ...this.authStatus };
  }

  cancelLogin(onLog?: (level: LogLevel, line: string) => void): boolean {
    this.clearLoginTimer();
    const child = this.loginChild;
    this.loginChild = null;
    if (!child) return false;

    try {
      child.kill();
    } catch {
      // Ignore kill errors
    }
    this.authStatus = {
      phase: "idle",
      hasOriginCert: false,
      certSource: "none",
      certPath: null,
      loginUrl: null,
      error: null,
      updatedAt: Date.now(),
    };
    onLog?.("info", "Cancelled in-progress Cloudflare browser login.");
    return true;
  }

  async clearPluginAuth(onLog?: (level: LogLevel, line: string) => void): Promise<CloudflareAuthStatus> {
    this.cancelLogin(onLog);
    await rm(this.paths.authDir, { recursive: true, force: true }).catch(() => {});
    this.authStatus = createIdleCloudflareAuthStatus();
    onLog?.("info", "Cleared plugin-scoped Cloudflare authorization certificate.");
    return this.getAuthStatus();
  }

  /**
   * Creates a Cloudflare Named Tunnel, saves its credentials JSON under
   * `~/.dsh/magpie-tunnel/credentials/<name>.json`, and binds DNS CNAME for `hostname`.
   */
  async provisionHostedDomain(
    binaryPath: string,
    request: DomainProvisionRequest,
    onLog: (level: LogLevel, line: string) => void,
  ): Promise<DomainProvisionResult> {
    const hostname = normalizeHostname(request.hostname || "");
    if (!hostname || !isValidHostname(hostname)) {
      return {
        ok: false,
        error: `Invalid Cloudflare-hosted hostname: "${request.hostname ?? ""}". Example: magpie.example.com`,
      };
    }

    const detectedCert = await this.detectOriginCert();
    if (!detectedCert.certPath) {
      return {
        ok: false,
        error:
          "Cloudflare authorization certificate (cert.pem) not found. Click 'Authorize Cloudflare Domain' first.",
      };
    }

    await mkdir(this.paths.credentialsDir, { recursive: true, mode: 0o700 });

    const userSuppliedName = Boolean(request.tunnelName?.trim());
    const baseTunnelName = userSuppliedName
      ? sanitizeTunnelName(request.tunnelName ?? "", "dsh-magpie")
      : sanitizeTunnelName(`dsh-magpie-${hostname}`, "dsh-magpie");

    const env = buildIsolatedEnv(this.paths.authDir);

    let chosenName = baseTunnelName;
    let credPath = path.join(this.paths.credentialsDir, `${chosenName}.json`);
    let createResult: CommandExecResult | null = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt === 1) {
        const suffix = crypto.randomBytes(2).toString("hex");
        chosenName = `${baseTunnelName.slice(0, 42)}-${suffix}`;
        credPath = path.join(this.paths.credentialsDir, `${chosenName}.json`);
      }

      onLog("info", `Creating Cloudflare Named Tunnel "${chosenName}" for ${hostname}...`);
      const args = [
        "tunnel",
        "--origincert",
        detectedCert.certPath,
        "create",
        "--credentials-file",
        credPath,
        "--output",
        "json",
        chosenName,
      ];

      createResult = await this.execCommand(binaryPath, args, env, COMMAND_TIMEOUT_MS);
      if (createResult.code === 0) {
        break;
      }

      const combinedErr = `${createResult.stderr}\n${createResult.stdout}`;
      const alreadyExists = /already exists|duplicate|tunnel with name/i.test(combinedErr);
      if (alreadyExists && !userSuppliedName && attempt === 0) {
        onLog("warn", `Tunnel name "${chosenName}" already exists; retrying with unique suffix...`);
        continue;
      }

      return {
        ok: false,
        error: redactSensitive(
          combinedErr.trim() || `cloudflared tunnel create failed (code=${createResult.code})`,
        ),
      };
    }

    if (!createResult || createResult.code !== 0) {
      return { ok: false, error: "Failed to create Cloudflare Named Tunnel" };
    }

    let tunnelId = "";
    try {
      const parsedOut = JSON.parse(createResult.stdout.trim()) as { id?: string; TunnelID?: string };
      tunnelId = (parsedOut.id ?? parsedOut.TunnelID ?? "").trim();
    } catch {
      // Fallback: extract from credentials JSON file
    }

    if (!tunnelId) {
      try {
        const credRaw = await readFile(credPath, "utf8");
        const parsedCred = JSON.parse(credRaw) as { TunnelID?: string };
        tunnelId = (parsedCred.TunnelID ?? "").trim();
      } catch (err) {
        return {
          ok: false,
          error: `Tunnel created, but failed to read credentials JSON at ${credPath}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        };
      }
    }

    if (!tunnelId) {
      return {
        ok: false,
        error: "Tunnel created, but TunnelID could not be extracted from cloudflared output.",
      };
    }

    if (process.platform !== "win32") {
      await chmod(credPath, 0o600).catch(() => {});
    }

    const overwriteDns = request.overwriteDns !== false;
    const routeArgs = [
      "tunnel",
      "--origincert",
      detectedCert.certPath,
      "route",
      "dns",
      ...(overwriteDns ? ["--overwrite-dns"] : []),
      tunnelId,
      hostname,
    ];

    onLog("info", `Binding Cloudflare DNS CNAME for ${hostname} -> tunnel ${tunnelId}...`);
    const routeResult = await this.execCommand(binaryPath, routeArgs, env, COMMAND_TIMEOUT_MS);
    const routeText = redactSensitive(`${routeResult.stderr}\n${routeResult.stdout}`.trim());

    if (routeResult.code !== 0) {
      return {
        ok: false,
        tunnelId,
        tunnelName: chosenName,
        hostname,
        credentialsFile: credPath,
        error:
          routeText ||
          `Tunnel created (${tunnelId}), but DNS route failed (code=${routeResult.code}). Confirm "${hostname}" belongs to the Cloudflare zone you authorized.`,
      };
    }

    onLog("info", `Bound Cloudflare domain ${hostname} -> tunnel ${chosenName} (${tunnelId}).`);

    return {
      ok: true,
      tunnelId,
      tunnelName: chosenName,
      hostname,
      credentialsFile: credPath,
      dnsMessage: routeText || `CNAME record created for ${hostname}`,
    };
  }

  dispose(): void {
    this.cancelLogin();
  }

  private clearLoginTimer(): void {
    if (this.loginTimer) {
      clearTimeout(this.loginTimer);
      this.loginTimer = null;
    }
  }
}
