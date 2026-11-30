import { API_PREFIX } from "../shared/defaults.js";
import type {
  ActionApiResponse,
  LogsApiResponse,
  StateApiResponse,
  TunnelConfigPatch,
} from "../shared/types.js";

function apiUrl(suffix: string): string {
  return `${API_PREFIX}${suffix}`;
}

async function requestJson<T>(suffix: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(suffix), {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok && !(data && typeof data === "object" && "snapshot" in data)) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export const tunnelApi = {
  getState(): Promise<StateApiResponse> {
    return requestJson<StateApiResponse>("/state", { method: "GET" });
  },

  start(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/start", { method: "POST" });
  },

  stop(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/stop", { method: "POST" });
  },

  preflight(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/preflight", { method: "POST" });
  },

  saveConfig(patch: TunnelConfigPatch): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/config", {
      method: "POST",
      body: JSON.stringify(patch),
    });
  },

  importLocal(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/import-local", { method: "POST" });
  },

  installBinary(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/binary/install", { method: "POST" });
  },

  cancelBinaryInstall(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/binary/cancel", { method: "POST" });
  },

  getLogs(limit = 120): Promise<LogsApiResponse> {
    return requestJson<LogsApiResponse>(`/logs?limit=${limit}`, { method: "GET" });
  },

  purge(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/purge", { method: "POST" });
  },
};
