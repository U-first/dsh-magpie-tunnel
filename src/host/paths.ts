import os from "node:os";
import path from "node:path";

export interface PluginPaths {
  dataDir: string;
  configPath: string;
  binDir: string;
  runtimeDir: string;
  runtimeConfigPath: string;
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
  return {
    dataDir,
    configPath: path.join(dataDir, "config.json"),
    binDir: path.join(dataDir, "bin"),
    runtimeDir,
    runtimeConfigPath: path.join(runtimeDir, "config.yml"),
  };
}
