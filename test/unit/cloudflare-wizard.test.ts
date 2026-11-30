import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CloudflareWizard, type CommandExecResult } from "../../src/host/cloudflare-wizard.js";
import { resolvePluginPaths } from "../../src/host/paths.js";

describe("CloudflareWizard (isolated login + hosted domain provisioning)", () => {
  let tmpDir: string;
  let systemCertPath: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "dmt-wizard-"));
    systemCertPath = path.join(tmpDir, "system-cloudflared", "cert.pem");
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("reports idle when no cert exists, detects system cert, and prefers plugin cert", async () => {
    const paths = resolvePluginPaths(path.join(tmpDir, "data"));
    const wizard = new CloudflareWizard({ paths, systemCertPath });

    const idle = await wizard.getAuthStatus();
    expect(idle.phase).toBe("idle");
    expect(idle.hasOriginCert).toBe(false);
    expect(idle.certSource).toBe("none");

    await mkdir(path.dirname(systemCertPath), { recursive: true });
    await writeFile(systemCertPath, "SYSTEM-CERT", "utf8");

    const sys = await wizard.getAuthStatus();
    expect(sys.phase).toBe("authorized");
    expect(sys.certSource).toBe("system");
    expect(sys.certPath).toBe(systemCertPath);

    await mkdir(path.dirname(paths.pluginOriginCertPath), { recursive: true });
    await writeFile(paths.pluginOriginCertPath, "PLUGIN-CERT", "utf8");

    const plugin = await wizard.getAuthStatus();
    expect(plugin.phase).toBe("authorized");
    expect(plugin.certSource).toBe("plugin");
    expect(plugin.certPath).toBe(paths.pluginOriginCertPath);

    // Clearing plugin auth removes only plugin cert, leaving system cert intact
    const afterClear = await wizard.clearPluginAuth();
    expect(afterClear.certSource).toBe("system");
    expect(await readFile(systemCertPath, "utf8")).toBe("SYSTEM-CERT");
  });

  it("runs isolated browser login, captures loginUrl, and marks authorized on cert creation", async () => {
    const paths = resolvePluginPaths(path.join(tmpDir, "data"));
    let capturedEnv: NodeJS.ProcessEnv | undefined;

    const fakeSpawn = ((_cmd: string, _args: string[], opts: { env?: NodeJS.ProcessEnv }) => {
      capturedEnv = opts?.env;
      const emitter = new EventEmitter() as EventEmitter & {
        stdout: PassThrough;
        stderr: PassThrough;
        killed: boolean;
        kill: () => boolean;
      };
      emitter.stdout = new PassThrough();
      emitter.stderr = new PassThrough();
      emitter.killed = false;
      emitter.kill = () => {
        emitter.killed = true;
        return true;
      };

      setTimeout(() => {
        emitter.stderr.write(
          "Please open the following URL and log in with your Cloudflare account:\nhttps://dash.cloudflare.com/argotunnel?aud=&callback=https%3A%2F%2Flogin.cloudflareaccess.org%2Fabc\n",
        );
      }, 20);

      setTimeout(async () => {
        await mkdir(path.dirname(paths.pluginOriginCertPath), { recursive: true });
        await writeFile(paths.pluginOriginCertPath, "-----BEGIN CERTIFICATE-----\nMOCK\n-----END CERTIFICATE-----\n");
        emitter.emit("exit", 0);
      }, 80);

      return emitter;
    }) as unknown as typeof import("node:child_process").spawn;

    const wizard = new CloudflareWizard({ paths, systemCertPath, spawnImpl: fakeSpawn });
    const logs: string[] = [];
    const status = await wizard.startLogin("/fake/cloudflared", (_lvl, line) => logs.push(line));

    expect(capturedEnv?.HOME).toBe(paths.authDir);
    expect(capturedEnv?.USERPROFILE).toBe(paths.authDir);
    expect(status.loginUrl).toMatch(/^https:\/\/dash\.cloudflare\.com\/argotunnel\?/);

    await new Promise((r) => setTimeout(r, 150));
    const finalStatus = await wizard.getAuthStatus();
    expect(finalStatus.phase).toBe("authorized");
    expect(finalStatus.hasOriginCert).toBe(true);
    expect(finalStatus.certSource).toBe("plugin");
  });

  it("creates Named Tunnel, retries on duplicate auto-generated name, and routes Cloudflare DNS", async () => {
    const paths = resolvePluginPaths(path.join(tmpDir, "data"));
    await mkdir(path.dirname(paths.pluginOriginCertPath), { recursive: true });
    await writeFile(paths.pluginOriginCertPath, "CERT", "utf8");

    const calls: string[][] = [];
    const fakeExec = async (
      _binary: string,
      args: string[],
    ): Promise<CommandExecResult> => {
      calls.push(args);
      if (args.includes("create")) {
        // Simulate first auto-name already exists, second succeeds
        if (calls.filter((c) => c.includes("create")).length === 1) {
          return { code: 1, stdout: "", stderr: "tunnel with name already exists" };
        }
        const credIdx = args.indexOf("--credentials-file");
        const credPath = args[credIdx + 1]!;
        await writeFile(
          credPath,
          JSON.stringify({
            AccountTag: "acc",
            TunnelID: "11111111-2222-3333-4444-555555555555",
            TunnelSecret: "mock-secret==",
          }),
          "utf8",
        );
        return {
          code: 0,
          stdout: JSON.stringify({ id: "11111111-2222-3333-4444-555555555555" }),
          stderr: "",
        };
      }
      if (args.includes("route")) {
        return {
          code: 0,
          stdout: "",
          stderr: "Added CNAME magpie.example.com which will route to this tunnel",
        };
      }
      return { code: 1, stdout: "", stderr: "unexpected command" };
    };

    const wizard = new CloudflareWizard({ paths, systemCertPath, execCommand: fakeExec });
    const res = await wizard.provisionHostedDomain(
      "/fake/cloudflared",
      { hostname: "https://MAGPIE.Example.COM/", overwriteDns: true },
      () => {},
    );

    expect(res.ok).toBe(true);
    expect(res.hostname).toBe("magpie.example.com");
    expect(res.tunnelId).toBe("11111111-2222-3333-4444-555555555555");
    expect(res.credentialsFile).toContain(paths.credentialsDir);
    expect(calls.length).toBe(3); // 2 creates + 1 route dns
    expect(calls[2]).toContain("--overwrite-dns");
    expect(calls[2]).toContain("magpie.example.com");
  });

  it("rejects invalid hostname and missing origin cert cleanly", async () => {
    const paths = resolvePluginPaths(path.join(tmpDir, "data"));
    const wizard = new CloudflareWizard({ paths, systemCertPath });

    const badHost = await wizard.provisionHostedDomain(
      "/fake/cloudflared",
      { hostname: "not a domain" },
      () => {},
    );
    expect(badHost.ok).toBe(false);
    expect(badHost.error).toMatch(/Invalid Cloudflare-hosted hostname/i);

    const noCert = await wizard.provisionHostedDomain(
      "/fake/cloudflared",
      { hostname: "magpie.example.com" },
      () => {},
    );
    expect(noCert.ok).toBe(false);
    expect(noCert.error).toMatch(/cert\.pem/i);
  });
});
