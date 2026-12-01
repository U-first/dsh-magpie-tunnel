import type { TunnelEngineId } from "../../shared/types.js";
import {
  CloudflaredSidecarEngine,
  type CloudflaredEngineOptions,
} from "./cloudflared/engine.js";
import type { TunnelEngine } from "./types.js";
import { WorkerWsTunnelEngine, type WorkerWsEngineOptions } from "./worker-ws/engine.js";

export interface EngineRegistryOptions {
  binDir: string;
  runtimeDir: string;
  workerWs?: WorkerWsEngineOptions;
  cloudflared?: Partial<Omit<CloudflaredEngineOptions, "binDir" | "runtimeDir">>;
}

export function createEngineRegistry(
  options: EngineRegistryOptions,
): Map<TunnelEngineId, TunnelEngine> {
  const registry = new Map<TunnelEngineId, TunnelEngine>();
  registry.set("worker-ws", new WorkerWsTunnelEngine(options.workerWs));
  registry.set(
    "cloudflared",
    new CloudflaredSidecarEngine({
      binDir: options.binDir,
      runtimeDir: options.runtimeDir,
      ...options.cloudflared,
    }),
  );
  return registry;
}
