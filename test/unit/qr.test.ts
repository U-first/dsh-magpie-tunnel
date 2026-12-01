import { describe, expect, it } from "vitest";
import { buildQrSvgData, generateQrMatrix } from "../../src/client/qr.js";

describe("Zero-dependency QR encoder (src/client/qr.ts)", () => {
  it("encodes short and medium URLs with valid 7x7 finder patterns in three corners", () => {
    const matrix = generateQrMatrix("https://ws.ohmyai.de5.net/v1");
    expect(matrix).not.toBeNull();
    expect(matrix!.version).toBeGreaterThanOrEqual(2);
    expect(matrix!.size).toBe(21 + (matrix!.version - 1) * 4);

    const at = (r: number, c: number) => matrix!.modules[r * matrix!.size + c];
    const n = matrix!.size;

    // Top-left, top-right, bottom-left 7x7 finder outer borders must be dark (1)
    for (let i = 0; i < 7; i += 1) {
      expect(at(0, i)).toBe(1);
      expect(at(6, i)).toBe(1);
      expect(at(0, n - 7 + i)).toBe(1);
      expect(at(n - 7, i)).toBe(1);
    }
    // Center 3x3 dark block of top-left finder
    expect(at(3, 3)).toBe(1);
    expect(at(3, n - 4)).toBe(1);
    expect(at(n - 4, 3)).toBe(1);
  });

  it("builds a valid SVG path + quiet zone for long workers.dev URLs", () => {
    const svg = buildQrSvgData("https://dsh-magpie-tunnel.2805197236.workers.dev/v1");
    expect(svg).not.toBeNull();
    expect(svg!.viewBox).toBeGreaterThan(30);
    expect(svg!.path).toMatch(/^M\d+,\d+h\d+v1h-\d+z/);
    expect(svg!.path.length).toBeGreaterThan(200);
  });

  it("returns null gracefully when input exceeds Version 6 byte capacity", () => {
    expect(generateQrMatrix("a".repeat(200))).toBeNull();
    expect(buildQrSvgData("a".repeat(200))).toBeNull();
  });
});
