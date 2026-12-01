import type { ChildProcess } from "node:child_process";
import type {
  BinaryInfo,
  DownloadProgress,
  LogLevel,
  TunnelConfig,
  TunnelEngineId,
} from "../../shared/types.js";

export interface EngineStartContext {
  config: TunnelConfig;
  metricsPort: number;
  onLog: (level: LogLevel, line: string) => void;
  onUnexpectedExit: (
    code: number | null,
    signal: NodeJS.Signals | null,
    detail?: string,
  ) => void;
}

export interface EngineRunningHandle {
  engineId: TunnelEngineId;
  pid: number | null;
  metricsPort: number | null;
  /** Child process handle for sidecar-based engines (omitted for in-process engines like worker-ws). */
  child?: ChildProcess;
  /** Engine-private in-process session handle (used by zero-binary worker-ws). */
  session?: unknown;
  runtimeConfigPath?: string;
  stopping: boolean;
}

export interface EngineHealthResult {
  ok: boolean;
  latencyMs: number;
  detail?: string;
}

/**
 * Pluggable sidecar engine abstraction.
 * Keeps TunnelManager completely decoupled from worker-ws vs. cloudflared specifics.
 */
export interface TunnelEngine {
  readonly id: TunnelEngineId;
  readonly displayName: string;

  inspectBinary(config: TunnelConfig): Promise<BinaryInfo>;

  start(ctx: EngineStartContext): Promise<EngineRunningHandle>;

  stop(handle: EngineRunningHandle): Promise<void>;

  probeHealth(handle: EngineRunningHandle, timeoutMs?: number): Promise<EngineHealthResult>;

  installManagedBinary?(
    onProgress: (progress: DownloadProgress) => void,
    signal?: AbortSignal,
    config?: TunnelConfig,
  ): Promise<BinaryInfo>;
}
