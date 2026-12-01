/**
 * Provides access to the single-file minified Cloudflare Worker bundle embedded
 * into `lib/index.js` at build time by `scripts/build.mjs`.
 */

declare const __DMT_EMBEDDED_EDGE_WORKER__: string | undefined;

export function getEmbeddedEdgeWorkerSource(): string {
  if (typeof __DMT_EMBEDDED_EDGE_WORKER__ === "string") {
    return __DMT_EMBEDDED_EDGE_WORKER__;
  }
  return "";
}
