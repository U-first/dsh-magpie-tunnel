import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_CONFIG } from "../shared/defaults.js";
import type { TunnelConfig } from "../shared/types.js";
import { validateConfigPatch, type ValidationResult } from "../shared/validation.js";
import { resolvePluginPaths, type PluginPaths } from "./paths.js";

/**
 * Migrates legacy persisted configs:
 * - v0.2.0 / v0.3.0 configs using the removed `quick` mode -> `named`
 * - v0.1.0 configs without `tunnelMode` -> `named`
 * - v0.1.0 - v0.3.x configs using the removed `libcfd` placeholder -> `cloudflared`
 * - v0.1.0 - v0.3.x configs without an explicit `engine` field that have cloudflared credentials/token -> `cloudflared`
 */
function migrateLegacyConfigObject(parsed: unknown): unknown {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return parsed;
  }
  const obj = { ...(parsed as Record<string, unknown>) };
  if (obj.tunnelMode === "quick" || !("tunnelMode" in obj) || obj.tunnelMode === undefined) {
    obj.tunnelMode = "named";
  }
  if (obj.engine === "libcfd") {
    obj.engine = "cloudflared";
  } else if (
    (!("engine" in obj) || obj.engine === undefined) &&
    (Boolean(obj.tunnelId) || Boolean(obj.credentialsFile) || Boolean(obj.tunnelToken)) &&
    !obj.workerUrl &&
    !obj.workerSecret
  ) {
    obj.engine = "cloudflared";
  }
  return obj;
}

/**
 * Atomic JSON configuration store under ~/.dsh/magpie-tunnel/config.json.
 */
export class ConfigStore {
  readonly paths: PluginPaths;
  private cached: TunnelConfig | null = null;

  constructor(dataDir?: string) {
    this.paths = resolvePluginPaths(dataDir);
  }

  async load(): Promise<TunnelConfig> {
    if (this.cached) {
      return { ...this.cached };
    }
    try {
      const raw = await readFile(this.paths.configPath, "utf8");
      const parsed: unknown = migrateLegacyConfigObject(JSON.parse(raw));
      const validated = validateConfigPatch(parsed, { ...DEFAULT_CONFIG });
      if (validated.ok) {
        this.cached = validated.config;
        return { ...validated.config };
      }
    } catch {
      // Missing or unreadable config file falls back cleanly to defaults.
    }
    this.cached = { ...DEFAULT_CONFIG };
    return { ...this.cached };
  }

  async save(config: TunnelConfig): Promise<TunnelConfig> {
    const validated = validateConfigPatch(config, { ...DEFAULT_CONFIG });
    if (!validated.ok) {
      throw new Error(`Invalid configuration: ${validated.errors.join("; ")}`);
    }
    await mkdir(this.paths.dataDir, { recursive: true, mode: 0o700 });
    const tmpFile = path.join(
      this.paths.dataDir,
      `config.json.tmp.${process.pid}.${Date.now()}`,
    );
    const serialized = `${JSON.stringify(validated.config, null, 2)}\n`;
    await writeFile(tmpFile, serialized, { encoding: "utf8", mode: 0o600 });
    try {
      await rename(tmpFile, this.paths.configPath);
    } catch {
      // Windows can fail atomic rename if target is briefly locked; fall back safely.
      await writeFile(this.paths.configPath, serialized, { encoding: "utf8", mode: 0o600 });
      await rm(tmpFile, { force: true }).catch(() => {});
    }
    this.cached = validated.config;
    return { ...validated.config };
  }

  async update(patch: unknown): Promise<ValidationResult> {
    const current = await this.load();
    const validated = validateConfigPatch(patch, current);
    if (!validated.ok) {
      return validated;
    }
    const saved = await this.save(validated.config);
    return { ok: true, config: saved };
  }

  async purge(): Promise<void> {
    this.cached = { ...DEFAULT_CONFIG };
    await rm(this.paths.dataDir, { recursive: true, force: true });
  }
}
