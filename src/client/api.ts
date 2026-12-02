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
import { formatRequestCancelled, formatRequestTimeout } from "./i18n.js";

const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
const LONG_REQUEST_TIMEOUT_MS = 90_000;
const BINARY_DOWNLOAD_TIMEOUT_MS = 300_000;

function apiUrl(suffix: string): string {
  return `${API_PREFIX}${suffix}`;
}

export async function requestJson<T>(
  suffix: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  let res: Response;
  try {
    res = await fetch(apiUrl(suffix), {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      signal: controller.signal,
      headers: {
        accept: "application/json",
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      if (timedOut) {
        throw new Error(formatRequestTimeout(Math.round(timeoutMs / 1000), suffix));
      }
      throw new Error(formatRequestCancelled(suffix));
    }
    throw err;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }

  const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  const isStructuredActionError =
    data !== null &&
    typeof data === "object" &&
    data.ok === false &&
    "snapshot" in data;
  if (!res.ok && !isStructuredActionError) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export const tunnelApi = {
  getState(): Promise<StateApiResponse> {
    return requestJson<StateApiResponse>("/state", { method: "GET" });
  },

  start(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/start", { method: "POST" }, BINARY_DOWNLOAD_TIMEOUT_MS);
  },

  stop(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/stop", { method: "POST" });
  },

  preflight(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/preflight", { method: "POST" });
  },

  verifyPublic(): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/verify-public", { method: "POST" }, LONG_REQUEST_TIMEOUT_MS);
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
    return requestJson<ActionApiResponse>(
      "/cloudflare/provision",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      LONG_REQUEST_TIMEOUT_MS,
    );
  },

  inspectCloudflareWorker(payload: WorkerInspectRequest): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>("/worker/inspect", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deployCloudflareWorker(payload: WorkerDeployRequest): Promise<ActionApiResponse> {
    return requestJson<ActionApiResponse>(
      "/worker/deploy",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      LONG_REQUEST_TIMEOUT_MS,
    );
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
    return requestJson<ActionApiResponse>("/binary/install", { method: "POST" }, BINARY_DOWNLOAD_TIMEOUT_MS);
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
