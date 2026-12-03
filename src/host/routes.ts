import type { IncomingMessage, ServerResponse } from "node:http";
import { API_PREFIX, PLUGIN_VERSION } from "../shared/defaults.js";
import { cloneConfigForDisplay } from "../shared/redact.js";
import type {
  DomainProvisionRequest,
  StateApiResponse,
  WorkerDeployRequest,
  WorkerInspectRequest,
} from "../shared/types.js";
import type { TunnelManager } from "./tunnel-manager.js";

const MAX_BODY_BYTES = 64 * 1024;

export interface WebServerLike {
  protocol?: string;
  register: (route: {
    kind: "exact";
    path: string;
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
  }) => (() => void) | void;
}

export interface BrowserAuthLike {
  isAuthenticated?: (req: IncomingMessage, secure: boolean) => boolean;
}

export type PeerAdmissionLike = { readonly peer: unknown } | { readonly rejection: number };

export interface ConnectionServiceLike {
  admit?: (req: IncomingMessage) => PeerAdmissionLike;
  requestRejection?: (req: IncomingMessage) => number | undefined;
  browserAuth?: BrowserAuthLike;
}

export interface CordisScopeLike {
  get?: (name: string) => unknown;
  effect?: (callback: () => (() => void) | void, label?: string) => (() => void) | void;
  webServer?: WebServerLike;
  connection?: ConnectionServiceLike;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  try {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "content-length": Buffer.byteLength(payload),
    });
    res.end(payload);
  } catch {
    // Socket may already be closed by client.
  }
}

async function readJsonBody(
  req: IncomingMessage,
): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const finish = (res: { ok: true; value: unknown } | { ok: false; error: string }) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    req.on("data", (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        finish({ ok: false, error: `Request payload exceeds ${MAX_BODY_BYTES} bytes` });
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (total === 0) {
        finish({ ok: true, value: {} });
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        finish({ ok: true, value: JSON.parse(text) });
      } catch {
        finish({ ok: false, error: "Malformed JSON request body" });
      }
    });

    req.on("error", (err) => {
      finish({ ok: false, error: err.message });
    });
  });
}

function resolveConnectionService(
  scoped: CordisScopeLike,
  rootCtx?: CordisScopeLike,
): ConnectionServiceLike | null {
  for (const candidate of [scoped, rootCtx]) {
    if (!candidate) continue;
    try {
      if (typeof candidate.get === "function") {
        const conn = candidate.get("connection") as ConnectionServiceLike | undefined;
        if (conn) return conn;
        continue;
      }
      if (candidate.connection) return candidate.connection;
    } catch {
      // Optional service in standalone compositions or un-injected Cordis getter.
    }
  }
  return null;
}

/**
 * Registers all `/dsh-magpie-tunnel/*` HTTP endpoints on DSH's shared webServer.
 * Every route (both GET and POST) is guarded by DSH host admission
 * (`connection.admit` / `connection.requestRejection` / `connection.browserAuth`)
 * with fail-closed semantics so third-party web pages or unauthenticated callers
 * cannot read status or control the tunnel.
 */
export function registerTunnelRoutes(
  scoped: CordisScopeLike,
  manager: TunnelManager,
  rootCtx?: CordisScopeLike,
): (() => void)[] {
  const webServer = scoped.webServer;
  if (!webServer || typeof webServer.register !== "function") {
    return [];
  }

  const isCookieGateEnforced = (): boolean => {
    const conn = resolveConnectionService(scoped, rootCtx);
    return (
      typeof conn?.admit === "function" ||
      typeof conn?.requestRejection === "function" ||
      typeof conn?.browserAuth?.isAuthenticated === "function"
    );
  };

  const checkRequestAdmission = (req: IncomingMessage): number | null => {
    const conn = resolveConnectionService(scoped, rootCtx);
    if (!conn) return 401;

    if (typeof conn.admit === "function") {
      try {
        const admission = conn.admit(req);
        if (admission && "rejection" in admission && typeof admission.rejection === "number") {
          return admission.rejection;
        }
        if (admission && "peer" in admission) {
          return null;
        }
        return 403;
      } catch {
        return 403;
      }
    }

    if (typeof conn.requestRejection === "function") {
      try {
        const status = conn.requestRejection(req);
        return typeof status === "number" ? status : null;
      } catch {
        return 403;
      }
    }

    const auth = conn.browserAuth;
    if (auth && typeof auth.isAuthenticated === "function") {
      const secure = webServer.protocol === "https:";
      try {
        return auth.isAuthenticated(req, secure) ? null : 401;
      } catch {
        return 401;
      }
    }

    return 401;
  };

  const addRoute = (
    suffix: string,
    handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  ): (() => void) => {
    const fullPath = `${API_PREFIX}${suffix}`;
    const wrapped = async (req: IncomingMessage, res: ServerResponse) => {
      const rejection = checkRequestAdmission(req);
      if (rejection !== null) {
        sendJson(res, rejection, {
          ok: false,
          error:
            rejection === 403
              ? "Forbidden: request rejected by DSH host access check."
              : "Unauthorized: tunnel endpoints require an authenticated DSH Web GUI session.",
        });
        return;
      }
      try {
        await handler(req, res);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendJson(res, 500, { ok: false, error: message });
      }
    };

    let dispose: (() => void) | void;
    if (typeof scoped.effect === "function") {
      dispose = scoped.effect(
        () => webServer.register({ kind: "exact", path: fullPath, handler: wrapped }),
        `route:${fullPath}`,
      );
    } else {
      dispose = webServer.register({ kind: "exact", path: fullPath, handler: wrapped });
    }
    return typeof dispose === "function" ? dispose : () => {};
  };

  const requirePostAuth = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "Method Not Allowed (use POST)" });
      return false;
    }
    return true;
  };

  const disposers: (() => void)[] = [];

  disposers.push(
    addRoute("/state", async (req, res) => {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "Method Not Allowed" });
        return;
      }
      const [snapshot, config] = await Promise.all([
        manager.getSnapshot(),
        manager.getConfig(),
      ]);
      const payload: StateApiResponse = {
        snapshot,
        config: cloneConfigForDisplay(config),
        cookieGateEnforced: isCookieGateEnforced(),
        pluginVersion: PLUGIN_VERSION,
        lastWorkerInspect: manager.getLastWorkerInspect(),
      };
      sendJson(res, 200, payload);
    }),
  );

  disposers.push(
    addRoute("/config", async (req, res) => {
      if (req.method === "GET") {
        const config = await manager.getConfig();
        sendJson(res, 200, { ok: true, config: cloneConfigForDisplay(config) });
        return;
      }
      if (!requirePostAuth(req, res)) return;
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, 400, { ok: false, error: body.error });
        return;
      }
      const result = await manager.updateConfig(body.value);
      sendJson(res, result.ok ? 200 : 400, {
        ok: result.ok,
        error: result.errors?.join("; "),
        config: result.config ? cloneConfigForDisplay(result.config) : undefined,
        snapshot: result.snapshot,
      });
    }),
  );

  disposers.push(
    addRoute("/start", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.start();
      sendJson(res, result.ok ? 200 : 409, result);
    }),
  );

  disposers.push(
    addRoute("/stop", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.stop();
      sendJson(res, result.ok ? 200 : 500, result);
    }),
  );

  disposers.push(
    addRoute("/preflight", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const { report, snapshot } = await manager.runPreflightCheck();
      sendJson(res, 200, { ok: report.ok, preflight: report, snapshot });
    }),
  );

  disposers.push(
    addRoute("/verify-public", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.verifyPublicConnection();
      sendJson(res, 200, result);
    }),
  );

  disposers.push(
    addRoute("/cloudflare/login/start", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.startCloudflareLogin();
      sendJson(res, result.ok ? 200 : 409, result);
    }),
  );

  disposers.push(
    addRoute("/cloudflare/login/cancel", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.cancelCloudflareLogin();
      sendJson(res, 200, result);
    }),
  );

  disposers.push(
    addRoute("/cloudflare/logout", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.clearCloudflareAuth();
      sendJson(res, 200, result);
    }),
  );

  disposers.push(
    addRoute("/cloudflare/provision", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, 400, { ok: false, error: body.error });
        return;
      }
      const raw = (body.value && typeof body.value === "object"
        ? body.value
        : {}) as Partial<DomainProvisionRequest>;
      const result = await manager.provisionCloudflareDomain({
        hostname: typeof raw.hostname === "string" ? raw.hostname : "",
        tunnelName: typeof raw.tunnelName === "string" ? raw.tunnelName : undefined,
        overwriteDns: typeof raw.overwriteDns === "boolean" ? raw.overwriteDns : true,
      });
      sendJson(res, result.ok ? 200 : 400, {
        ok: result.ok,
        error: result.error,
        provisionResult: result.provisionResult,
        config: cloneConfigForDisplay(result.config),
        snapshot: result.snapshot,
      });
    }),
  );

  disposers.push(
    addRoute("/worker/inspect", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, 400, { ok: false, error: body.error });
        return;
      }
      const raw = (body.value && typeof body.value === "object"
        ? body.value
        : {}) as Partial<WorkerInspectRequest>;
      const result = await manager.inspectCloudflareWorker({
        apiToken: typeof raw.apiToken === "string" ? raw.apiToken : "",
        accountId: typeof raw.accountId === "string" ? raw.accountId : undefined,
      });
      sendJson(res, result.ok ? 200 : 400, {
        ok: result.ok,
        error: result.error,
        workerInspect: result.workerInspect,
        snapshot: result.snapshot,
      });
    }),
  );

  disposers.push(
    addRoute("/worker/deploy", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, 400, { ok: false, error: body.error });
        return;
      }
      const raw = (body.value && typeof body.value === "object"
        ? body.value
        : {}) as Partial<WorkerDeployRequest>;
      const result = await manager.deployCloudflareWorker({
        apiToken: typeof raw.apiToken === "string" ? raw.apiToken : "",
        accountId: typeof raw.accountId === "string" ? raw.accountId : undefined,
        scriptName: typeof raw.scriptName === "string" ? raw.scriptName : undefined,
        hostname: typeof raw.hostname === "string" ? raw.hostname : undefined,
        rotateSecret: typeof raw.rotateSecret === "boolean" ? raw.rotateSecret : false,
      });
      sendJson(res, result.ok ? 200 : 400, {
        ok: result.ok,
        error: result.error,
        workerDeploy: result.workerDeploy,
        config: cloneConfigForDisplay(result.config),
        snapshot: result.snapshot,
      });
    }),
  );

  disposers.push(
    addRoute("/magpie-key/detect", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.detectAndSaveMagpieKey();
      sendJson(res, 200, {
        ok: result.ok,
        error: result.error,
        magpieKeyDetect: result.magpieKeyDetect,
        config: cloneConfigForDisplay(result.config),
        snapshot: result.snapshot,
      });
    }),
  );

  disposers.push(
    addRoute("/magpie-key/reveal", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.revealMagpieApiKey();
      sendJson(res, result.ok ? 200 : 404, result);
    }),
  );

  disposers.push(
    addRoute("/import-local", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const { result, config, snapshot } = await manager.importLocalConfig();
      sendJson(res, 200, {
        ok: result.found,
        importResult: result,
        config: cloneConfigForDisplay(config),
        snapshot,
      });
    }),
  );

  disposers.push(
    addRoute("/binary/install", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.installManagedBinary();
      sendJson(res, result.ok ? 200 : 500, result);
    }),
  );

  disposers.push(
    addRoute("/binary/cancel", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const cancelled = manager.cancelBinaryDownload();
      sendJson(res, 200, {
        ok: cancelled,
        snapshot: await manager.getSnapshot(),
      });
    }),
  );

  disposers.push(
    addRoute("/logs", async (req, res) => {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "Method Not Allowed" });
        return;
      }
      let limit: number | undefined;
      try {
        const parsed = new URL(req.url ?? "/logs", "http://127.0.0.1");
        const rawLimit = parsed.searchParams.get("limit");
        if (rawLimit) {
          const n = Number(rawLimit);
          if (Number.isInteger(n) && n > 0 && n <= 1000) limit = n;
        }
      } catch {
        // Ignore query parse failures.
      }
      sendJson(res, 200, manager.getLogs(limit));
    }),
  );

  disposers.push(
    addRoute("/purge", async (req, res) => {
      if (!requirePostAuth(req, res)) return;
      const result = await manager.purgeAllData();
      sendJson(res, 200, {
        ok: result.ok,
        config: cloneConfigForDisplay(result.config),
        snapshot: result.snapshot,
      });
    }),
  );

  return disposers;
}
