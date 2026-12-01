/**
 * Minimal zero-dependency QR Code generator (Byte mode, ECC Level L, Versions 1–6,
 * supporting up to 134 UTF-8 bytes — plenty for any HTTPS API Base URL).
 * Produces an exact ISO/IEC 18004 bit matrix and crisp SVG path string.
 */

interface VersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  eccPerBlock: number;
  blocks: number;
  alignment: readonly number[];
}

// ISO/IEC 18004 Table 9 (Error Correction Level L, Versions 1–6)
const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, eccPerBlock: 7, blocks: 1, alignment: [] },
  { version: 2, size: 25, dataCodewords: 34, eccPerBlock: 10, blocks: 1, alignment: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, eccPerBlock: 15, blocks: 1, alignment: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, eccPerBlock: 20, blocks: 1, alignment: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, eccPerBlock: 26, blocks: 1, alignment: [6, 30] },
  { version: 6, size: 41, dataCodewords: 136, eccPerBlock: 18, blocks: 2, alignment: [6, 34] },
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly: Uint8Array = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = (next[j] ?? 0) ^ poly[j]!;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data: Uint8Array, eccLen: number): Uint8Array {
  const gen = rsGeneratorPoly(eccLen);
  const rem = new Uint8Array(eccLen);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[eccLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < eccLen; j += 1) {
        rem[j] = rem[j]! ^ gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

function encodeDataBits(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator (0100) + 8-bit character count (Versions 1–9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  const maxBits = spec.dataCodewords * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(spec.dataCodewords);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i += 1) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) {
      byte = (byte << 1) | bits[i * 8 + b]!;
    }
    out[i] = byte;
  }

  const padBytes = [0xec, 0x11];
  for (let i = byteCount; i < spec.dataCodewords; i += 1) {
    out[i] = padBytes[(i - byteCount) % 2]!;
  }
  return out;
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const data = encodeDataBits(bytes, spec);
  const blockDataLen = spec.dataCodewords / spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];

  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = data.subarray(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeRemainder(slice, spec.eccPerBlock));
  }

  const total = spec.dataCodewords + spec.blocks * spec.eccPerBlock;
  const result = new Uint8Array(total);
  let idx = 0;
  for (let i = 0; i < blockDataLen; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) {
      result[idx++] = dataBlocks[b]![i]!;
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) {
      result[idx++] = eccBlocks[b]![i]!;
    }
  }
  return result;
}

function computeFormatBits(mask: number): number {
  const data = (0b01 << 3) | (mask & 0x7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function createBaseMatrix(spec: VersionSpec): { modules: Uint8Array; isFunc: Uint8Array } {
  const n = spec.size;
  const modules = new Uint8Array(n * n);
  const isFunc = new Uint8Array(n * n);

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r * n + c] = dark ? 1 : 0;
    isFunc[r * n + c] = 1;
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  for (let i = 8; i < n - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  const centers = spec.alignment;
  for (const r of centers) {
    for (const c of centers) {
      if ((r === 6 && c === 6) || (r === 6 && c === n - 7) || (r === n - 7 && c === 6)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, n - 1 - i, false);
  }
  for (let i = 0; i < 7; i += 1) {
    setFunc(n - 1 - i, 8, false);
  }
  setFunc(n - 8, 8, true);

  return { modules, isFunc };
}

function writeFormatInfo(modules: Uint8Array, size: number, mask: number): void {
  const bits = computeFormatBits(mask);
  for (let i = 0; i <= 5; i += 1) modules[i * size + 8] = (bits >>> i) & 1;
  modules[7 * size + 8] = (bits >>> 6) & 1;
  modules[8 * size + 8] = (bits >>> 7) & 1;
  modules[8 * size + 7] = (bits >>> 8) & 1;
  for (let i = 9; i < 15; i += 1) modules[8 * size + (14 - i)] = (bits >>> i) & 1;

  for (let i = 0; i < 8; i += 1) modules[8 * size + (size - 1 - i)] = (bits >>> i) & 1;
  for (let i = 8; i < 15; i += 1) modules[(size - 15 + i) * size + 8] = (bits >>> i) & 1;
}

function evaluatePenalty(modules: Uint8Array, n: number): number {
  let penalty = 0;
  for (let r = 0; r < n; r += 1) {
    let runColor = modules[r * n]!;
    let runLen = 1;
    for (let c = 1; c < n; c += 1) {
      const v = modules[r * n + c]!;
      if (v === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c += 1) {
    let runColor = modules[c]!;
    let runLen = 1;
    for (let r = 1; r < n; r += 1) {
      const v = modules[r * n + c]!;
      if (v === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = modules[r * n + c]!;
      if (
        v === modules[r * n + c + 1] &&
        v === modules[(r + 1) * n + c] &&
        v === modules[(r + 1) * n + c + 1]
      ) {
        penalty += 3;
      }
    }
  }
  let dark = 0;
  for (let i = 0; i < modules.length; i += 1) dark += modules[i]!;
  const pct = (dark * 100) / (n * n);
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return penalty;
}

export interface QrMatrix {
  version: number;
  size: number;
  modules: Uint8Array;
}

/**
 * Generates an ISO/IEC 18004 QR Code matrix for `text` (returns null if text exceeds 134 UTF-8 bytes).
 */
export function generateQrMatrix(text: string): QrMatrix | null {
  const bytes = new TextEncoder().encode(text);
  const spec = VERSION_SPECS.find((s) => bytes.length <= s.dataCodewords - 2);
  if (!spec) return null;

  const codewords = buildCodewords(bytes, spec);
  const { modules: base, isFunc } = createBaseMatrix(spec);
  const n = spec.size;

  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step += 1) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunc[r * n + c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        base[r * n + c] = bit;
      }
    }
    upward = !upward;
  }

  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestModules = base;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = new Uint8Array(base);
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (!isFunc[r * n + c] && maskCondition(mask, r, c)) {
          candidate[r * n + c] = (candidate[r * n + c] ?? 0) ^ 1;
        }
      }
    }
    writeFormatInfo(candidate, n, mask);
    const score = evaluatePenalty(candidate, n);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  writeFormatInfo(bestModules, n, bestMask);
  return { version: spec.version, size: n, modules: bestModules };
}

/**
 * Converts a QR matrix into an SVG `<path d="...">` string + viewBox size (including 4-module quiet zone).
 */
export function buildQrSvgData(text: string, quietZone = 4): { viewBox: number; path: string } | null {
  const qr = generateQrMatrix(text);
  if (!qr) return null;

  const { size, modules } = qr;
  const parts: string[] = [];
  for (let r = 0; r < size; r += 1) {
    let c = 0;
    while (c < size) {
      if (modules[r * size + c]) {
        const start = c;
        while (c < size && modules[r * size + c]) c += 1;
        const len = c - start;
        parts.push(`M${start + quietZone},${r + quietZone}h${len}v1h-${len}z`);
      } else {
        c += 1;
      }
    }
  }

  return {
    viewBox: size + quietZone * 2,
    path: parts.join(""),
  };
}
