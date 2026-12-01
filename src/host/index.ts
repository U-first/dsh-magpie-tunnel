import { PACKAGE_ID, TOOL_STATUS_NAME } from "../shared/defaults.js";
import { registerTunnelRoutes, type CordisScopeLike } from "./routes.js";
import { TunnelManager } from "./tunnel-manager.js";

export const name = PACKAGE_ID;

interface ToolsServiceLike {
  register?: (tool: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
    output: {
      schema: Record<string, unknown>;
      render: (args: unknown, value: { report?: string }) => Array<{ type: "text"; text: string }>;
    };
    execute: (args: unknown) => Promise<{ report: string }>;
  }) => (() => void) | void;
}

interface CordisContextLike extends CordisScopeLike {
  inject?: (deps: string[], callback: (scoped: CordisContextLike) => void) => void;
  on?: (event: string, listener: () => void | Promise<void>) => (() => void) | void;
  tools?: ToolsServiceLike;
  logger?: (tag: string) => { warn?: (msg: string) => void; info?: (msg: string) => void };
}

function makeWarn(ctx: CordisContextLike): (msg: string) => void {
  try {
    const logger = ctx.logger?.(PACKAGE_ID);
    if (logger && typeof logger.warn === "function") {
      return (msg: string) => logger.warn?.(msg);
    }
  } catch {
    // Fallback to console.warn
  }
  return (msg: string) => console.warn(`[${PACKAGE_ID}] ${msg}`);
}

function registerReadOnlyStatusTool(
  ctx: CordisContextLike,
  manager: TunnelManager,
  warn: (msg: string) => void,
): void {
  if (typeof ctx.inject !== "function") return;
  try {
    ctx.inject(["tools"], (scoped) => {
      try {
        if (typeof scoped.tools?.register !== "function") return;
        const dispose = scoped.tools.register({
          name: TOOL_STATUS_NAME,
          description:
            "Read-only status check for the dsh-magpie-tunnel Cloudflare Tunnel plugin: reports current tunnel phase, public URL, binary availability, Cloudflare domain auth state, Magpie key status (masked), and optional 4-gate preflight safety check. Never starts/stops the tunnel or exposes secrets.",
          parameters: {
            type: "object",
            properties: {
              runPreflight: {
                type: "boolean",
                description: "When true, runs a read-only 4-gate safety check against local Magpie.",
              },
            },
            additionalProperties: false,
          },
          output: {
            schema: {
              type: "object",
              properties: { report: { type: "string" } },
              required: ["report"],
              additionalProperties: false,
            },
            render(_args, value) {
              const text =
                typeof value?.report === "string"
                  ? value.report
                  : JSON.stringify(value, null, 2);
              return [{ type: "text", text }];
            },
          },
          async execute(args) {
            const shouldPreflight = Boolean(
              args && typeof args === "object" && (args as { runPreflight?: unknown }).runPreflight,
            );
            const preflightResult = shouldPreflight ? await manager.runPreflightCheck() : null;
            const snapshot =
              preflightResult?.snapshot ?? (await manager.getSnapshot({ refreshBinary: true }));
            const lines = [
              "dsh-magpie-tunnel status",
              `- phase: ${snapshot.phase}`,
              `- engine: ${snapshot.engineId}`,
              `- tunnelMode: ${snapshot.tunnelMode}`,
              `- publicUrl: ${snapshot.publicUrl ?? "(not running / not configured)"}`,
              `- originUrl: ${snapshot.originUrl}`,
              `- protocol: ${snapshot.protocol}`,
              `- pid: ${snapshot.pid ?? "none"}`,
              `- workerSecret: ${snapshot.hasWorkerSecret ? "configured (masked)" : "not configured"}`,
              `- cloudflareAuth: ${snapshot.cloudflareAuth.phase} (${snapshot.cloudflareAuth.certSource})`,
              `- magpieApiKey: ${snapshot.hasMagpieApiKey ? `configured (${snapshot.magpieApiKeyPreview ?? "masked"})` : "not configured"}`,
              `- binary: ${snapshot.binaryInfo?.source ?? "unknown"} (${snapshot.binaryInfo?.version ?? "n/a"})`,
            ];
            if (snapshot.downloadProgress && snapshot.downloadProgress.state !== "idle") {
              const pct =
                snapshot.downloadProgress.percent !== null &&
                snapshot.downloadProgress.percent !== undefined
                  ? ` ${snapshot.downloadProgress.percent}%`
                  : "";
              const msg = snapshot.downloadProgress.message
                ? ` — ${snapshot.downloadProgress.message}`
                : "";
              lines.push(`- download: ${snapshot.downloadProgress.state}${pct}${msg}`);
            }
            if (snapshot.lastError) {
              lines.push(`- lastError: ${snapshot.lastError}`);
            }
            if (snapshot.preflight) {
              lines.push(`- preflight: ${snapshot.preflight.ok ? "PASS" : "FAIL"}`);
              for (const check of snapshot.preflight.checks) {
                lines.push(`  - [${check.status.toUpperCase()}] ${check.id}: ${check.message}`);
              }
            }
            return { report: lines.join("\n") };
          },
        });
        if (typeof dispose === "function") {
          if (typeof scoped.effect === "function") {
            scoped.effect(() => dispose, "magpie-tunnel-status-tool");
          } else if (typeof scoped.on === "function") {
            scoped.on("dispose", dispose);
          }
        }
      } catch (err) {
        warn(`Could not register ${TOOL_STATUS_NAME}: ${String(err)}`);
      }
    });
  } catch (err) {
    warn(`Could not inject tools service: ${String(err)}`);
  }
}

/**
 * Cordis 4.1 Host Plugin entry point.
 * Must never throw during DSH boot.
 */
export function apply(ctx: CordisContextLike): void {
  const warn = makeWarn(ctx);
  try {
    const manager = new TunnelManager();

    if (typeof ctx.inject === "function") {
      ctx.inject(["webServer"], (scoped) => {
        try {
          registerTunnelRoutes(scoped, manager, ctx);
        } catch (err) {
          warn(`Failed to register webServer routes: ${String(err)}`);
        }
      });
    }

    registerReadOnlyStatusTool(ctx, manager, warn);

    void manager.bootstrapOnLoad().catch(() => {});

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      void manager.dispose().catch(() => {});
    };
    const onProcessExit = () => {
      cleanup();
    };
    process.once("beforeExit", onProcessExit);
    const detachAndCleanup = () => {
      process.off("beforeExit", onProcessExit);
      cleanup();
    };
    if (typeof ctx.effect === "function") {
      ctx.effect(() => detachAndCleanup, "magpie-tunnel-manager-dispose");
    }
    if (typeof ctx.on === "function") {
      ctx.on("dispose", detachAndCleanup);
    }
  } catch (err) {
    warn(`apply() failed safely: ${String(err)}`);
  }
}

export default { name, apply };
