/**
 * Zero-dependency 6-frame binary multiplexing protocol shared identically
 * between the Host engine (`src/host/engines/worker-ws/`) and the Cloudflare
 * Edge Worker (`src/edge/`).
 *
 * Wire format:
 *   Byte 0      : u8  frameType  (1=OPEN, 2=HEAD, 3=DATA, 4=END, 5=RESET, 6=WINDOW)
 *   Bytes 1..4  : u32 streamId   (big-endian unsigned, >= 1)
 *   Bytes 5..N  : payload
 */

export const PROTOCOL_VERSION = 1 as const;
export const PROTOCOL_HEADER = "x-dmt-protocol";
export const PROTOCOL_SUBPROTOCOL = "dmt.v1";
export const AUTH_SUBPROTOCOL_PREFIX = "dmt.auth.";

/**
 * Text heartbeat messages handled by Cloudflare Durable Object WebSocket
 * auto-response without waking a hibernated DO. All other frames are binary.
 */
export const HEARTBEAT_PING = "dmt:ping";
export const HEARTBEAT_PONG = "dmt:pong";

/** Maximum bytes per DATA frame (well under Cloudflare's 1 MiB WebSocket message limit). */
export const MAX_DATA_CHUNK_BYTES = 64 * 1024;

/** Maximum bytes allowed for JSON metadata in OPEN / HEAD frames. */
export const MAX_CONTROL_FRAME_BYTES = 256 * 1024;

/** Header length in bytes: 1-byte type + 4-byte streamId. */
export const FRAME_HEADER_BYTES = 5;

export const FrameType = {
  OPEN: 1,
  HEAD: 2,
  DATA: 3,
  END: 4,
  RESET: 5,
  WINDOW: 6,
} as const;

export type FrameTypeCode = (typeof FrameType)[keyof typeof FrameType];

export type HeaderEntry = [name: string, value: string];

export interface OpenPayload {
  method: string;
  path: string;
  headers: HeaderEntry[];
  hasBody: boolean;
}

export interface HeadPayload {
  status: number;
  headers: HeaderEntry[];
  hasBody: boolean;
}

export type TunnelFrame =
  | { type: typeof FrameType.OPEN; streamId: number; payload: OpenPayload }
  | { type: typeof FrameType.HEAD; streamId: number; payload: HeadPayload }
  | { type: typeof FrameType.DATA; streamId: number; payload: Uint8Array }
  | { type: typeof FrameType.END; streamId: number }
  | { type: typeof FrameType.RESET; streamId: number; reason: string }
  | { type: typeof FrameType.WINDOW; streamId: number; grantBytes: number };

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: false });

function assertStreamId(streamId: number): void {
  if (!Number.isInteger(streamId) || streamId < 1 || streamId > 0xffffffff) {
    throw new Error(`Invalid streamId: ${streamId}`);
  }
}

function writeFrameHeader(type: FrameTypeCode, streamId: number, payloadLength: number): Uint8Array {
  assertStreamId(streamId);
  const out = new Uint8Array(FRAME_HEADER_BYTES + payloadLength);
  out[0] = type;
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(1, streamId, false);
  return out;
}

/**
 * Encodes a structured TunnelFrame into a binary WebSocket message.
 */
export function encodeFrame(frame: TunnelFrame): Uint8Array {
  switch (frame.type) {
    case FrameType.OPEN: {
      const jsonBytes = textEncoder.encode(JSON.stringify(frame.payload));
      if (jsonBytes.byteLength > MAX_CONTROL_FRAME_BYTES) {
        throw new Error(`OPEN frame exceeds max control size (${jsonBytes.byteLength} bytes)`);
      }
      const out = writeFrameHeader(FrameType.OPEN, frame.streamId, jsonBytes.byteLength);
      out.set(jsonBytes, FRAME_HEADER_BYTES);
      return out;
    }
    case FrameType.HEAD: {
      const jsonBytes = textEncoder.encode(JSON.stringify(frame.payload));
      if (jsonBytes.byteLength > MAX_CONTROL_FRAME_BYTES) {
        throw new Error(`HEAD frame exceeds max control size (${jsonBytes.byteLength} bytes)`);
      }
      const out = writeFrameHeader(FrameType.HEAD, frame.streamId, jsonBytes.byteLength);
      out.set(jsonBytes, FRAME_HEADER_BYTES);
      return out;
    }
    case FrameType.DATA: {
      if (frame.payload.byteLength > MAX_DATA_CHUNK_BYTES) {
        throw new Error(
          `DATA frame exceeds MAX_DATA_CHUNK_BYTES (${frame.payload.byteLength} > ${MAX_DATA_CHUNK_BYTES})`,
        );
      }
      const out = writeFrameHeader(FrameType.DATA, frame.streamId, frame.payload.byteLength);
      out.set(frame.payload, FRAME_HEADER_BYTES);
      return out;
    }
    case FrameType.END: {
      return writeFrameHeader(FrameType.END, frame.streamId, 0);
    }
    case FrameType.RESET: {
      const reasonBytes = textEncoder.encode(frame.reason.slice(0, 512));
      const out = writeFrameHeader(FrameType.RESET, frame.streamId, reasonBytes.byteLength);
      out.set(reasonBytes, FRAME_HEADER_BYTES);
      return out;
    }
    case FrameType.WINDOW: {
      if (!Number.isInteger(frame.grantBytes) || frame.grantBytes < 1 || frame.grantBytes > 0xffffffff) {
        throw new Error(`Invalid WINDOW grantBytes: ${frame.grantBytes}`);
      }
      const out = writeFrameHeader(FrameType.WINDOW, frame.streamId, 4);
      const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
      view.setUint32(FRAME_HEADER_BYTES, frame.grantBytes, false);
      return out;
    }
  }
}

function toUint8Array(raw: Uint8Array | ArrayBuffer | ArrayBufferView): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
}

function parseHeadersArray(raw: unknown): HeaderEntry[] {
  if (!Array.isArray(raw)) {
    throw new Error("Frame headers must be an array");
  }
  const out: HeaderEntry[] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length !== 2) {
      throw new Error("Invalid header tuple in frame");
    }
    if (typeof item[0] !== "string" || typeof item[1] !== "string") {
      throw new Error("Header name and value must be strings");
    }
    out.push([item[0], item[1]]);
  }
  return out;
}

/**
 * Decodes and strictly validates a binary WebSocket message into a TunnelFrame.
 */
export function decodeFrame(raw: Uint8Array | ArrayBuffer | ArrayBufferView): TunnelFrame {
  const bytes = toUint8Array(raw);
  if (bytes.byteLength < FRAME_HEADER_BYTES) {
    throw new Error(`Truncated frame: expected >= ${FRAME_HEADER_BYTES} bytes, got ${bytes.byteLength}`);
  }

  const type = bytes[0]!;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const streamId = view.getUint32(1, false);
  if (streamId < 1) {
    throw new Error("Frame streamId must be >= 1");
  }

  const payloadBytes = bytes.subarray(FRAME_HEADER_BYTES);

  switch (type) {
    case FrameType.OPEN: {
      if (payloadBytes.byteLength > MAX_CONTROL_FRAME_BYTES) {
        throw new Error("OPEN frame payload exceeds limit");
      }
      const parsed = JSON.parse(textDecoder.decode(payloadBytes)) as Record<string, unknown>;
      if (typeof parsed.method !== "string" || !parsed.method) {
        throw new Error("OPEN frame missing method");
      }
      if (typeof parsed.path !== "string" || !parsed.path.startsWith("/")) {
        throw new Error("OPEN frame path must start with '/'");
      }
      return {
        type: FrameType.OPEN,
        streamId,
        payload: {
          method: parsed.method.toUpperCase(),
          path: parsed.path,
          headers: parseHeadersArray(parsed.headers),
          hasBody: Boolean(parsed.hasBody),
        },
      };
    }
    case FrameType.HEAD: {
      if (payloadBytes.byteLength > MAX_CONTROL_FRAME_BYTES) {
        throw new Error("HEAD frame payload exceeds limit");
      }
      const parsed = JSON.parse(textDecoder.decode(payloadBytes)) as Record<string, unknown>;
      const status = Number(parsed.status);
      // Reject 1xx interim statuses (e.g. 101 throws RangeError in new Response()).
      if (!Number.isInteger(status) || status < 200 || status > 599) {
        throw new Error(`Invalid HTTP status in HEAD frame: ${String(parsed.status)}`);
      }
      return {
        type: FrameType.HEAD,
        streamId,
        payload: {
          status,
          headers: parseHeadersArray(parsed.headers),
          hasBody: Boolean(parsed.hasBody),
        },
      };
    }
    case FrameType.DATA: {
      if (payloadBytes.byteLength > MAX_DATA_CHUNK_BYTES) {
        throw new Error(`DATA frame exceeds limit (${payloadBytes.byteLength} bytes)`);
      }
      return {
        type: FrameType.DATA,
        streamId,
        payload: payloadBytes.slice(),
      };
    }
    case FrameType.END: {
      if (payloadBytes.byteLength !== 0) {
        throw new Error(`END frame must have empty payload, got ${payloadBytes.byteLength} bytes`);
      }
      return { type: FrameType.END, streamId };
    }
    case FrameType.RESET: {
      if (payloadBytes.byteLength > MAX_CONTROL_FRAME_BYTES) {
        throw new Error("RESET frame payload exceeds limit");
      }
      return {
        type: FrameType.RESET,
        streamId,
        reason: textDecoder.decode(payloadBytes),
      };
    }
    case FrameType.WINDOW: {
      if (payloadBytes.byteLength !== 4) {
        throw new Error(`WINDOW frame must be 4 bytes, got ${payloadBytes.byteLength}`);
      }
      const grantBytes = view.getUint32(FRAME_HEADER_BYTES, false);
      if (grantBytes < 1) {
        throw new Error("WINDOW grantBytes must be >= 1");
      }
      return {
        type: FrameType.WINDOW,
        streamId,
        grantBytes,
      };
    }
    default:
      throw new Error(`Unknown tunnel frame type: ${type}`);
  }
}

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "cdn-loop",
]);

/**
 * Removes hop-by-hop and Cloudflare internal edge headers while preserving
 * authorization and forwarding context needed by local gateways.
 */
export function filterForwardedHeaders(entries: Iterable<HeaderEntry>): HeaderEntry[] {
  const list = Array.from(entries);
  const connectionNominated = new Set<string>();
  for (const [rawName, value] of list) {
    if (rawName.toLowerCase() === "connection") {
      for (const token of value.split(",")) {
        const trimmed = token.trim().toLowerCase();
        if (trimmed) connectionNominated.add(trimmed);
      }
    }
  }

  const out: HeaderEntry[] = [];
  for (const [rawName, value] of list) {
    const lower = rawName.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || connectionNominated.has(lower)) continue;
    if (lower.startsWith("cf-")) continue;
    out.push([lower, value]);
  }
  return out;
}

/**
 * Blocks sensitive dot-files, traversal segments, and `node_modules` paths at the edge
 * before traffic ever enters the local tunnel (defense-in-depth, CWE-441).
 */
function hasSensitiveSegment(pathname: string): boolean {
  for (const seg of pathname.split(/[/\\]/)) {
    if (!seg) continue;
    const lower = seg.toLowerCase();
    if (lower === ".." || lower === "." || lower === "node_modules") {
      return true;
    }
    // Block dot-segments such as /.env, /.git, /.aws, /.ssh (allow /.well-known).
    if (lower.startsWith(".") && lower !== ".well-known") {
      return true;
    }
  }
  return false;
}

export function isSensitiveBlockedPath(rawPath: string): boolean {
  // Decode the PATHNAME only — query strings carry legitimate %25 data (e.g. q=100%25done)
  // and must not be decoded or treated as traversal.
  let candidate = rawPath.split("?", 1)[0] || "/";
  // Check every round: any layer revealing a sensitive segment is blocked.
  // 8 rounds covers deeply nested encoding while the stable-state break bounds DoS cost.
  for (let i = 0; i < 8; i += 1) {
    if (hasSensitiveSegment(candidate)) return true;
    let next: string;
    try {
      next = decodeURIComponent(candidate);
    } catch {
      // Malformed escape in pathname: stop decoding and judge the current layer.
      // Do NOT reject outright — that false-positives on legitimate percent data.
      break;
    }
    if (next === candidate) break;
    candidate = next;
  }
  return hasSensitiveSegment(candidate);
}
