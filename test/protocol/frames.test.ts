import { describe, expect, it } from "vitest";
import {
  decodeFrame,
  encodeFrame,
  filterForwardedHeaders,
  FRAME_HEADER_BYTES,
  FrameType,
  isSensitiveBlockedPath,
  MAX_CONTROL_FRAME_BYTES,
  MAX_DATA_CHUNK_BYTES,
  type TunnelFrame,
} from "../../src/protocol/index.js";

describe("DMT v1 binary frame codec", () => {
  it("round-trips all 6 frame types cleanly", () => {
    const frames: TunnelFrame[] = [
      {
        type: FrameType.OPEN,
        streamId: 1,
        payload: {
          method: "POST",
          path: "/v1/chat/completions?stream=true",
          headers: [
            ["content-type", "application/json"],
            ["authorization", "Bearer sk-test"],
          ],
          hasBody: true,
        },
      },
      {
        type: FrameType.HEAD,
        streamId: 42,
        payload: {
          status: 200,
          headers: [["content-type", "text/event-stream"]],
          hasBody: true,
        },
      },
      {
        type: FrameType.DATA,
        streamId: 42,
        payload: new Uint8Array([0, 1, 2, 254, 255]),
      },
      {
        type: FrameType.END,
        streamId: 42,
      },
      {
        type: FrameType.RESET,
        streamId: 99,
        reason: "client_aborted",
      },
      {
        type: FrameType.WINDOW,
        streamId: 0xffffffff,
        grantBytes: 256 * 1024,
      },
    ];

    for (const frame of frames) {
      const encoded = encodeFrame(frame);
      const decoded = decodeFrame(encoded);
      expect(decoded).toEqual(frame);
    }
  });

  it("handles exact MAX_DATA_CHUNK_BYTES (64 KiB) and rejects 64 KiB + 1", () => {
    const exact = new Uint8Array(MAX_DATA_CHUNK_BYTES);
    exact.fill(0xab);
    const encoded = encodeFrame({ type: FrameType.DATA, streamId: 7, payload: exact });
    expect(encoded.byteLength).toBe(FRAME_HEADER_BYTES + MAX_DATA_CHUNK_BYTES);
    const decoded = decodeFrame(encoded);
    expect(decoded.type).toBe(FrameType.DATA);
    if (decoded.type === FrameType.DATA) {
      expect(decoded.payload.byteLength).toBe(MAX_DATA_CHUNK_BYTES);
      expect(decoded.payload[0]).toBe(0xab);
      expect(decoded.payload[MAX_DATA_CHUNK_BYTES - 1]).toBe(0xab);
    }

    const oversized = new Uint8Array(MAX_DATA_CHUNK_BYTES + 1);
    expect(() => encodeFrame({ type: FrameType.DATA, streamId: 7, payload: oversized })).toThrow(
      /MAX_DATA_CHUNK_BYTES/,
    );

    // Also reject oversized DATA on decode
    const rawOversized = new Uint8Array(FRAME_HEADER_BYTES + MAX_DATA_CHUNK_BYTES + 1);
    rawOversized[0] = FrameType.DATA;
    new DataView(rawOversized.buffer).setUint32(1, 7, false);
    expect(() => decodeFrame(rawOversized)).toThrow(/exceeds limit/);
  });

  it("rejects malformed frames, invalid streamIds, unknown types, and oversized control frames", () => {
    // Truncated
    expect(() => decodeFrame(new Uint8Array([1, 0, 0]))).toThrow(/Truncated/);

    // streamId === 0
    expect(() => encodeFrame({ type: FrameType.END, streamId: 0 })).toThrow(/Invalid streamId/);
    const zeroSid = new Uint8Array([FrameType.END, 0, 0, 0, 0]);
    expect(() => decodeFrame(zeroSid)).toThrow(/streamId must be >= 1/);

    // Unknown type
    const badType = new Uint8Array([99, 0, 0, 0, 1]);
    expect(() => decodeFrame(badType)).toThrow(/Unknown tunnel frame type/);

    // Non-empty END payload
    const badEnd = new Uint8Array([FrameType.END, 0, 0, 0, 1, 0xff]);
    expect(() => decodeFrame(badEnd)).toThrow(/empty payload/);

    // Invalid WINDOW size & grantBytes=0
    const badWinSize = new Uint8Array([FrameType.WINDOW, 0, 0, 0, 1, 0, 1]);
    expect(() => decodeFrame(badWinSize)).toThrow(/must be 4 bytes/);
    const zeroGrant = new Uint8Array([FrameType.WINDOW, 0, 0, 0, 1, 0, 0, 0, 0]);
    expect(() => decodeFrame(zeroGrant)).toThrow(/grantBytes must be >= 1/);

    // Invalid OPEN path (missing leading '/')
    const badPathBytes = new TextEncoder().encode(
      JSON.stringify({ method: "GET", path: "v1/models", headers: [], hasBody: false }),
    );
    const badOpen = new Uint8Array(FRAME_HEADER_BYTES + badPathBytes.byteLength);
    badOpen[0] = FrameType.OPEN;
    new DataView(badOpen.buffer).setUint32(1, 1, false);
    badOpen.set(badPathBytes, FRAME_HEADER_BYTES);
    expect(() => decodeFrame(badOpen)).toThrow(/path must start with/);

    // Oversized OPEN control frame
    const hugeHeaderValue = "x".repeat(MAX_CONTROL_FRAME_BYTES);
    expect(() =>
      encodeFrame({
        type: FrameType.OPEN,
        streamId: 1,
        payload: {
          method: "GET",
          path: "/v1/models",
          headers: [["x-big", hugeHeaderValue]],
          hasBody: false,
        },
      }),
    ).toThrow(/exceeds max control size/);
  });

  it("filters hop-by-hop and cf-* headers while preserving auth and API headers", () => {
    const filtered = filterForwardedHeaders([
      ["Host", "magpie.example.com"],
      ["Connection", "keep-alive, x-custom-hop"],
      ["X-Custom-Hop", "drop-me"],
      ["Transfer-Encoding", "chunked"],
      ["CF-Connecting-IP", "1.2.3.4"],
      ["CF-Ray", "abc123"],
      ["Authorization", "Bearer sk-magpie-123"],
      ["Content-Type", "application/json"],
      ["X-Request-Id", "req-42"],
    ]);

    expect(filtered).toEqual([
      ["authorization", "Bearer sk-magpie-123"],
      ["content-type", "application/json"],
      ["x-request-id", "req-42"],
    ]);
  });

  it("blocks sensitive dot/traversal paths while allowing /.well-known and API routes", () => {
    expect(isSensitiveBlockedPath("/.env")).toBe(true);
    expect(isSensitiveBlockedPath("/.env.local")).toBe(true);
    expect(isSensitiveBlockedPath("/.git/config")).toBe(true);
    expect(isSensitiveBlockedPath("/%2e%2e/.env")).toBe(true);
    expect(isSensitiveBlockedPath("/v1/../.git/HEAD")).toBe(true);
    expect(isSensitiveBlockedPath("/node_modules/pkg/index.js")).toBe(true);
    expect(isSensitiveBlockedPath("/sub/.ssh/id_rsa")).toBe(true);

    expect(isSensitiveBlockedPath("/v1/models")).toBe(false);
    expect(isSensitiveBlockedPath("/v1/chat/completions")).toBe(false);
    expect(isSensitiveBlockedPath("/.well-known/openid-configuration")).toBe(false);
  });
});
