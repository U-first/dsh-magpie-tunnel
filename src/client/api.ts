import { API_PREFIX } from "../shared/defaults.js";
import type {
  ActionApiResponse,
  DomainProvisionRequest,
  LogsApiResponse,
  StateApiResponse,
  TunnelConfigPatch,
  WorkerDeployRequest,
  WorkerInspectRequest,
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

  verifyPublic(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/verify-public", { method: "POST" });
  },

  saveConfig(patch: TunnelConfigPatch): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/config", {
      method: "POST",
      body: JSON.stringify(patch),
    });
  },

  startCloudflareLogin(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/cloudflare/login/start", { method: "POST" });
  },

  cancelCloudflareLogin(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/cloudflare/login/cancel", { method: "POST" });
  },

  clearCloudflareAuth(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/cloudflare/logout", { method: "POST" });
  },

  provisionCloudflareDomain(payload: DomainProvisionRequest): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/cloudflare/provision", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  inspectCloudflareWorker(payload: WorkerInspectRequest): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/worker/inspect", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deployCloudflareWorker(payload: WorkerDeployRequest): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/worker/deploy", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  detectMagpieKey(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/magpie-key/detect", { method: "POST" });
  },

  revealMagpieKey(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/magpie-key/reveal", { method: "POST" });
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
