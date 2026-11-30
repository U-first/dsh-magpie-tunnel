import type { TunnelEngineId } from "../../shared/types.js";
import {
  CloudflaredSidecarEngine,
  type CloudflaredEngineOptions,
} from "./cloudflared/engine.js";
import { LibcfdSidecarEngine, type LibcfdEngineOptions } from "./libcfd/engine.js";
import type { TunnelEngine } from "./types.js";

export interface EngineRegistryOptions {
  binDir: string;
  runtimeDir: string;
  cloudflared?: Partial<Omit<CloudflaredEngineOptions, "binDir" | "runtimeDir">>;
  libcfd?: Partial<Omit<LibcfdEngineOptions, "binDir" | "runtimeDir">>;
}

export function createEngineRegistry(
  options: EngineRegistryOptions,
): Map<TunnelEngineId, TunnelEngine> {
  const registry = new Map<TunnelEngineId, TunnelEngine>();
  registry.set(
    "cloudflared",
    new CloudflaredSidecarEngine({
      binDir: options.binDir,
      runtimeDir: options.runtimeDir,
      ...options.cloudflared,
    }),
  );
  registry.set(
    "libcfd",
    new LibcfdSidecarEngine({
      binDir: options.binDir,
      runtimeDir: options.runtimeDir,
      ...options.libcfd,
    }),
  );
  return registry;
}
