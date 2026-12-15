/**
 * [INPUT]: Local raster screenshot files (PNG, JPEG, WebP) and raw image buffers.
 * [OUTPUT]: Pixel dimensions, SHA-256 digests, and pure-CSS Oklab 3x2 LQIP integers (zero dependencies).
 * [POS]: Image inspection utility for the embedded ui-journey-review engine (MIT, adapted from BIAsia/ui-journey-review).
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Pure Node zero-dependency image inspector shared by the builder and tests.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeZlib from "node:zlib";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function rgbToOklab(r: number, g: number, b: number): readonly [number, number, number] {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);
  const l = 0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bl;
  const m = 0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bl;
  const s = 0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bl;
  const lCbrt = Math.cbrt(l);
  const mCbrt = Math.cbrt(m);
  const sCbrt = Math.cbrt(s);
  return [
    0.2104542553 * lCbrt + 0.793617785 * mCbrt - 0.0040720468 * sCbrt,
    1.9779984951 * lCbrt - 2.428592205 * mCbrt + 0.4505937099 * sCbrt,
    0.0259040371 * lCbrt + 0.7827717662 * mCbrt - 0.808675766 * sCbrt,
  ];
}

/**
 * Compute a 20-bit signed integer Oklab 3x2 LQIP from a PNG buffer (zero dependencies).
 * Returns null for non-PNG, interlaced, or non-8-bit images.
 */
export function computePngLqip(buf: Buffer): number | null {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) return null;
  let pos = 8;
  let w = 0;
  let h = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks: Buffer[] = [];
  let plte: Buffer | null = null;
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString("ascii");
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd > buf.length) break;
    if (type === "IHDR" && len >= 13) {
      w = buf.readUInt32BE(dataStart);
      h = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8] ?? 0;
      colorType = buf[dataStart + 9] ?? 0;
      interlace = buf[dataStart + 12] ?? 0;
    } else if (type === "PLTE") {
      plte = buf.subarray(dataStart, dataEnd);
    } else if (type === "IDAT") {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }
    pos = dataEnd + 4;
  }
  const bppMap: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = bppMap[colorType];
  if (!w || !h || bitDepth !== 8 || interlace !== 0 || !bpp || !idatChunks.length) return null;
  let raw: Buffer;
  try {
    raw = NodeZlib.inflateSync(Buffer.concat(idatChunks));
  } catch {
    return null;
  }
  const stride = w * bpp;
  if (raw.length < h * (stride + 1)) return null;

  const sums: Array<[number, number, number, number]> = Array.from({ length: 6 }, () => [
    0, 0, 0, 0,
  ]);
  let prev = new Uint8Array(stride);
  let row = new Uint8Array(stride);
  const rowStep = Math.max(1, Math.floor(h / 48));
  const colStep = Math.max(1, Math.floor(w / 48));

  for (let y = 0; y < h; y++) {
    const rowStart = y * (stride + 1);
    const ftype = raw[rowStart];
    for (let i = 0; i < stride; i++) {
      let val = raw[rowStart + 1 + i] ?? 0;
      if (ftype === 1) {
        if (i >= bpp) val = (val + (row[i - bpp] ?? 0)) & 0xff;
      } else if (ftype === 2) {
        val = (val + (prev[i] ?? 0)) & 0xff;
      } else if (ftype === 3) {
        const left = i >= bpp ? (row[i - bpp] ?? 0) : 0;
        val = (val + ((left + (prev[i] ?? 0)) >> 1)) & 0xff;
      } else if (ftype === 4) {
        const a = i >= bpp ? (row[i - bpp] ?? 0) : 0;
        const b = prev[i] ?? 0;
        const c = i >= bpp ? (prev[i - bpp] ?? 0) : 0;
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = (val + pr) & 0xff;
      }
      row[i] = val;
    }
    if (y % rowStep === 0) {
      const cy = y * 2 < h ? 0 : 1;
      for (let x = 0; x < w; x += colStep) {
        const cx = Math.min(2, Math.floor((x * 3) / w));
        const off = x * bpp;
        let r: number;
        let g: number;
        let b: number;
        if (colorType === 6 || colorType === 2) {
          r = row[off] ?? 0;
          g = row[off + 1] ?? 0;
          b = row[off + 2] ?? 0;
        } else if (colorType === 3 && plte && (row[off] ?? 0) * 3 + 2 < plte.length) {
          const idx = (row[off] ?? 0) * 3;
          r = plte[idx] ?? 0;
          g = plte[idx + 1] ?? 0;
          b = plte[idx + 2] ?? 0;
        } else {
          r = g = b = row[off] ?? 0;
        }
        const cell = sums[cy * 3 + cx]!;
        cell[0] += r;
        cell[1] += g;
        cell[2] += b;
        cell[3] += 1;
      }
    }
    const tmp = prev;
    prev = row;
    row = tmp;
  }

  let avgL = 0;
  let avgA = 0;
  let avgB = 0;
  const cellL: number[] = [];
  for (const [r, g, b, count] of sums) {
    const n = Math.max(1, count);
    const [L, a, bVal] = rgbToOklab(r / n, g / n, b / n);
    cellL.push(L);
    avgL += L;
    avgA += a;
    avgB += bVal;
  }
  avgL /= 6;
  avgA /= 6;
  avgB /= 6;

  const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
  const ll = clampInt(((avgL - 0.12) / 0.8) * 3, 0, 3);
  const aaa = clampInt(((avgA + 0.35) / 0.7) * 7, 0, 7);
  const bbb = clampInt(((avgB + 0.35) / 0.7) * 7, 0, 7);
  const cs = cellL.map((L) => clampInt(L * 3, 0, 3));
  const packed =
    ((cs[0] ?? 0) << 18) |
    ((cs[1] ?? 0) << 16) |
    ((cs[2] ?? 0) << 14) |
    ((cs[3] ?? 0) << 12) |
    ((cs[4] ?? 0) << 10) |
    ((cs[5] ?? 0) << 8) |
    (ll << 6) |
    (aaa << 3) |
    bbb;
  return packed - 524288;
}

export interface InspectedImage {
  readonly width: number;
  readonly height: number;
  readonly format: "png" | "jpeg" | "webp";
  readonly bytes: number;
  readonly sha256: string;
}

/**
 * Parse pixel dimensions from PNG, JPEG, or WebP buffers without external dependencies.
 */
export function readImageDimensions(buf: Buffer): {
  readonly width: number;
  readonly height: number;
  readonly format: "png" | "jpeg" | "webp";
} {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    throw new Error("Unsupported or truncated image buffer");
  }

  // PNG: 8-byte signature + IHDR width/height at offsets 16..24
  if (buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIG)) {
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
      format: "png",
    };
  }

  // WebP: RIFF....WEBP followed by VP8 / VP8L / VP8X chunk
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    const chunk = buf.subarray(12, 16).toString("ascii");
    if (chunk === "VP8X" && buf.length >= 30) {
      const width = 1 + ((buf[24] ?? 0) | ((buf[25] ?? 0) << 8) | ((buf[26] ?? 0) << 16));
      const height = 1 + ((buf[27] ?? 0) | ((buf[28] ?? 0) << 8) | ((buf[29] ?? 0) << 16));
      return { width, height, format: "webp" };
    }
    if (chunk === "VP8L" && buf.length >= 25 && buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height, format: "webp" };
    }
    if (chunk === "VP8 " && buf.length >= 30) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      return { width, height, format: "webp" };
    }
  }

  // JPEG: SOI (0xFF 0xD8) followed by SOF0..SOF15 markers
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= buf.length) {
      while (offset < buf.length && buf[offset] !== 0xff) offset++;
      while (offset < buf.length && buf[offset] === 0xff) offset++;
      if (offset >= buf.length) break;
      const marker = buf[offset++] ?? 0;
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > buf.length) break;
      const len = buf.readUInt16BE(offset);
      if (len < 2 || offset + len > buf.length) break;
      const isSOF =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSOF && offset + 7 <= buf.length) {
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        return { width, height, format: "jpeg" };
      }
      offset += len;
    }
  }

  throw new Error("Unrecognized raster image format (expected PNG, JPEG, or WebP)");
}

function sha256Buffer(buf: Buffer | Uint8Array): string {
  return NodeCrypto.createHash("sha256").update(buf).digest("hex");
}

export async function inspectImage(filePath: string): Promise<InspectedImage> {
  const buf = await NodeFSP.readFile(filePath);
  const { width, height, format } = readImageDimensions(buf);
  return {
    width,
    height,
    format,
    bytes: buf.length,
    sha256: sha256Buffer(buf),
  };
}
