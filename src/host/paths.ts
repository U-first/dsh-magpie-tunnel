import os from "node:os";
import path from "node:path";

export interface PluginPaths {
  dataDir: string;
  configPath: string;
  binDir: string;
  runtimeDir: string;
  runtimeConfigPath: string;
  authDir: string;
  pluginOriginCertPath: string;
  credentialsDir: string;
}

export function resolveDataDir(overrideDir?: string): string {
  if (overrideDir && overrideDir.trim()) {
    return path.resolve(overrideDir.trim());
  }
  const envDir = process.env.DSH_MAGPIE_TUNNEL_HOME;
  if (envDir && envDir.trim()) {
    return path.resolve(envDir.trim());
  }
  return path.join(os.homedir(), ".dsh", "magpie-tunnel");
}

export function resolvePluginPaths(overrideDir?: string): PluginPaths {
  const dataDir = resolveDataDir(overrideDir);
  const runtimeDir = path.join(dataDir, "runtime");
  const authDir = path.join(dataDir, "auth");
  return {
    dataDir,
    configPath: path.join(dataDir, "config.json"),
    binDir: path.join(dataDir, "bin"),
    runtimeDir,
    runtimeConfigPath: path.join(runtimeDir, "config.yml"),
    authDir,
    pluginOriginCertPath: path.join(authDir, ".cloudflared", "cert.pem"),
    credentialsDir: path.join(dataDir, "credentials"),
  };
}
