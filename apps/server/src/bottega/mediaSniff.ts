/**
 * [INPUT]: Media filenames, file header bytes (first 32 bytes), and optional trusted MIME or source path hints.
 * [OUTPUT]: Single bidirectional MIME <-> canonical extension table, filename lookup, and magic-first media sniffing.
 * [POS]: Shared by AppAssets HTTP delivery and AppFiles ingestion so stored extensions and served MIME types agree.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Mime from "effect/http/Mime";
import * as Option from "effect/Option";

export interface SniffMediaOptions {
  readonly sourcePath?: string | undefined;
  readonly trustedMimeType?: string | undefined;
}

export interface SniffedMediaType {
  readonly type: string;
  readonly storageExt: string;
}

interface MediaTypeEntry {
  readonly mime: string;
  readonly ext: string;
  readonly extAliases?: readonly string[];
  readonly mimeAliases?: readonly string[];
}

const MEDIA_TYPES: readonly MediaTypeEntry[] = [
  // Images
  { mime: "image/png", ext: "png" },
  { mime: "image/jpeg", ext: "jpg", extAliases: ["jpeg", "jfif"] },
  { mime: "image/gif", ext: "gif" },
  { mime: "image/webp", ext: "webp" },
  { mime: "image/avif", ext: "avif" },
  { mime: "image/bmp", ext: "bmp", mimeAliases: ["image/x-ms-bmp"] },
  { mime: "image/svg+xml", ext: "svg" },
  { mime: "image/heic", ext: "heic", mimeAliases: ["image/heic-sequence"] },
  // Videos
  { mime: "video/mp4", ext: "mp4" },
  { mime: "video/quicktime", ext: "mov" },
  { mime: "video/webm", ext: "webm" },
  { mime: "video/x-m4v", ext: "m4v" },
  // Audio
  { mime: "audio/mpeg", ext: "mp3", mimeAliases: ["audio/mp3"] },
  { mime: "audio/wav", ext: "wav", mimeAliases: ["audio/x-wav", "audio/wave", "audio/vnd.wave"] },
  { mime: "audio/ogg", ext: "ogg", extAliases: ["oga", "opus"] },
  { mime: "audio/flac", ext: "flac", mimeAliases: ["audio/x-flac"] },
  { mime: "audio/mp4", ext: "m4a", mimeAliases: ["audio/x-m4a", "audio/m4a"] },
  { mime: "audio/aac", ext: "aac", mimeAliases: ["audio/x-aac"] },
];

const ENTRY_BY_EXT = new Map<string, MediaTypeEntry>();
const ENTRY_BY_MIME = new Map<string, MediaTypeEntry>();

for (const entry of MEDIA_TYPES) {
  ENTRY_BY_EXT.set(entry.ext, entry);
  for (const alias of entry.extAliases ?? []) {
    ENTRY_BY_EXT.set(alias, entry);
  }
  ENTRY_BY_MIME.set(entry.mime, entry);
  for (const alias of entry.mimeAliases ?? []) {
    ENTRY_BY_MIME.set(alias, entry);
  }
}

const VALID_MIME_PATTERN = /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/;
const SAFE_EXT_PATTERN = /^[a-z0-9]{1,12}$/;
const ASCII_DECODER = new TextDecoder("latin1");

function extractExtension(filename: string): string | undefined {
  const basename = filename.split(/[\\/]/).at(-1) ?? "";
  const dot = basename.lastIndexOf(".");
  if (dot <= 0 || dot === basename.length - 1) return undefined;
  const ext = basename.slice(dot + 1).toLowerCase();
  return SAFE_EXT_PATTERN.test(ext) ? ext : undefined;
}

function normalizeMime(mimeType: string | undefined): string | undefined {
  if (!mimeType) return undefined;
  const base = mimeType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return VALID_MIME_PATTERN.test(base) ? base : undefined;
}

function matchesBytes(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
  if (bytes.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (bytes[offset + i] !== expected[i]) return false;
  }
  return true;
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  return ASCII_DECODER.decode(bytes.subarray(offset, offset + length));
}

function sniffIsoBmff(
  bytes: Uint8Array,
  sourceExt: string | undefined,
  trustedMime: string | undefined,
): MediaTypeEntry | undefined {
  if (bytes.length < 12 || asciiAt(bytes, 4, 4) !== "ftyp") return undefined;
  const major = asciiAt(bytes, 8, 4);
  const brands = new Set<string>([major]);
  for (let offset = 16; offset + 4 <= bytes.length; offset += 4) {
    brands.add(asciiAt(bytes, offset, 4));
  }

  if (brands.has("avif") || brands.has("avis")) return ENTRY_BY_EXT.get("avif");
  if (
    brands.has("heic") ||
    brands.has("heix") ||
    brands.has("hevc") ||
    brands.has("hevx") ||
    (major === "mif1" &&
      (trustedMime === "image/heic" ||
        ((!trustedMime || trustedMime === "application/octet-stream") && sourceExt === "heic")))
  ) {
    return ENTRY_BY_EXT.get("heic");
  }
  if (major === "qt  " || brands.has("qt  ")) return ENTRY_BY_EXT.get("mov");
  if (major === "M4A " || major === "M4B ") return ENTRY_BY_EXT.get("m4a");
  if (major === "M4V " || major === "M4VH" || major === "M4VP") return ENTRY_BY_EXT.get("m4v");

  if (
    major === "mp41" ||
    major === "mp42" ||
    major === "isom" ||
    major === "iso2" ||
    major === "iso3" ||
    major === "iso4" ||
    major === "iso5" ||
    major === "iso6" ||
    major === "avc1" ||
    major === "dash" ||
    major === "mp71" ||
    major === "MSNV" ||
    major === "f4v " ||
    brands.has("mp41") ||
    brands.has("mp42") ||
    brands.has("isom")
  ) {
    if (brands.has("M4A ") && !brands.has("M4V ")) return ENTRY_BY_EXT.get("m4a");
    if (brands.has("M4V ")) return ENTRY_BY_EXT.get("m4v");
    if (trustedMime === "audio/mp4") return ENTRY_BY_EXT.get("m4a");
    if (trustedMime === "video/x-m4v") return ENTRY_BY_EXT.get("m4v");
    if (trustedMime === "video/mp4") return ENTRY_BY_EXT.get("mp4");
    if (sourceExt === "m4a") return ENTRY_BY_EXT.get("m4a");
    if (sourceExt === "m4v") return ENTRY_BY_EXT.get("m4v");
    return ENTRY_BY_EXT.get("mp4");
  }
  return undefined;
}

function sniffSvg(bytes: Uint8Array): MediaTypeEntry | undefined {
  let offset = 0;
  if (matchesBytes(bytes, 0, [0xef, 0xbb, 0xbf])) offset = 3;
  while (offset < bytes.length) {
    const byte = bytes[offset]!;
    if (byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d) {
      offset += 1;
      continue;
    }
    break;
  }
  const text = asciiAt(bytes, offset, bytes.length - offset).toLowerCase();
  if (/^<svg(?:\s|>|\/|$)/.test(text)) return ENTRY_BY_EXT.get("svg");
  if (text.startsWith("<?xml") && /<svg(?:\s|>|\/|$)/.test(text)) return ENTRY_BY_EXT.get("svg");
  return undefined;
}

function sniffMagic(
  headBytes: Uint8Array,
  sourceExt: string | undefined,
  trustedMime: string | undefined,
): MediaTypeEntry | undefined {
  const bytes = headBytes.subarray(0, 32);
  if (bytes.length === 0) return undefined;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (matchesBytes(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return ENTRY_BY_EXT.get("png");
  }
  // JPEG: FF D8 FF
  if (matchesBytes(bytes, 0, [0xff, 0xd8, 0xff])) {
    return ENTRY_BY_EXT.get("jpg");
  }
  // GIF: GIF87a / GIF89a
  if (bytes.length >= 6) {
    const sig = asciiAt(bytes, 0, 6);
    if (sig === "GIF87a" || sig === "GIF89a") return ENTRY_BY_EXT.get("gif");
  }
  // RIFF containers: WebP / WAV
  if (bytes.length >= 12 && asciiAt(bytes, 0, 4) === "RIFF") {
    const kind = asciiAt(bytes, 8, 4);
    if (kind === "WEBP") return ENTRY_BY_EXT.get("webp");
    if (kind === "WAVE") return ENTRY_BY_EXT.get("wav");
  }
  // ISO BMFF: AVIF / HEIC / MOV / M4A / M4V / MP4
  const iso = sniffIsoBmff(bytes, sourceExt, trustedMime);
  if (iso) return iso;
  // FLAC: fLaC
  if (bytes.length >= 4 && asciiAt(bytes, 0, 4) === "fLaC") {
    return ENTRY_BY_EXT.get("flac");
  }
  // Ogg: OggS
  if (bytes.length >= 4 && asciiAt(bytes, 0, 4) === "OggS") {
    return ENTRY_BY_EXT.get("ogg");
  }
  // EBML (WebM; preserve trusted audio/webm and Matroska container metadata).
  if (matchesBytes(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
    const text = asciiAt(bytes, 4, bytes.length - 4);
    if (trustedMime === "audio/webm") return undefined;
    if (text.includes("webm")) return ENTRY_BY_EXT.get("webm");
    if (!text.includes("matroska")) {
      if (trustedMime === "video/webm") return ENTRY_BY_EXT.get("webm");
      if (
        trustedMime !== "video/x-matroska" &&
        trustedMime !== "audio/x-matroska" &&
        sourceExt !== "mkv" &&
        sourceExt !== "mka"
      ) {
        return ENTRY_BY_EXT.get("webm");
      }
    }
  }
  // MP3 ID3v2 header
  if (
    bytes.length >= 10 &&
    asciiAt(bytes, 0, 3) === "ID3" &&
    bytes[3]! < 0xff &&
    bytes[4]! < 0xff &&
    (bytes[6]! | bytes[7]! | bytes[8]! | bytes[9]!) < 0x80
  ) {
    return ENTRY_BY_EXT.get("mp3");
  }
  // ADTS AAC frame sync (layer bits == 00)
  if (
    bytes.length >= 7 &&
    bytes[0] === 0xff &&
    (bytes[1]! & 0xf6) === 0xf0 &&
    (bytes[2]! & 0x3c) !== 0x3c
  ) {
    return ENTRY_BY_EXT.get("aac");
  }
  // Raw MPEG Audio Layer III frame sync (layer bits == 01)
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    (bytes[1]! & 0xe0) === 0xe0 &&
    (bytes[1]! & 0x18) !== 0x08 &&
    (bytes[1]! & 0x06) === 0x02 &&
    (bytes[2]! & 0xf0) !== 0xf0 &&
    (bytes[2]! & 0xf0) !== 0x00 &&
    (bytes[2]! & 0x0c) !== 0x0c
  ) {
    return ENTRY_BY_EXT.get("mp3");
  }
  // BMP: "BM" + 4-byte reserved zeros at offset 6..9 (prevents matching plain text starting with "BM")
  if (
    bytes.length >= 14 &&
    bytes[0] === 0x42 &&
    bytes[1] === 0x4d &&
    bytes[6] === 0x00 &&
    bytes[7] === 0x00 &&
    bytes[8] === 0x00 &&
    bytes[9] === 0x00
  ) {
    return ENTRY_BY_EXT.get("bmp");
  }
  // SVG text header
  return sniffSvg(bytes);
}

/** Looks up a media MIME type from the shared bidirectional table using a filename's extension. */
export function mediaMimeByFilename(filename: string): string | undefined {
  const ext = extractExtension(filename);
  return ext ? ENTRY_BY_EXT.get(ext)?.mime : undefined;
}

/**
 * Determines the real MIME type and canonical storage extension from the first 32 bytes.
 * Precedence: magic bytes -> trusted source MIME -> sourcePath extension -> application/octet-stream.
 * Display names must never be passed here and never affect storageExt.
 * @public
 */
export function sniffMediaType(
  headBytes: Uint8Array,
  options?: SniffMediaOptions,
): SniffedMediaType {
  const sourceExt = options?.sourcePath ? extractExtension(options.sourcePath) : undefined;
  const rawTrustedMime = normalizeMime(options?.trustedMimeType);
  const trustedMime = rawTrustedMime
    ? (ENTRY_BY_MIME.get(rawTrustedMime)?.mime ?? rawTrustedMime)
    : undefined;

  // 1. Magic byte detection (first 32 bytes)
  const magic = sniffMagic(headBytes, sourceExt, trustedMime);
  if (magic) {
    return { type: magic.mime, storageExt: magic.ext };
  }

  // 2. Trusted source metadata (skip generic octet-stream so sourcePath can still identify known formats)
  if (trustedMime && trustedMime !== "application/octet-stream") {
    const known = ENTRY_BY_MIME.get(trustedMime);
    if (known) {
      return { type: known.mime, storageExt: known.ext };
    }
    const extFromMime = Option.getOrUndefined(Mime.getExtension(trustedMime))?.toLowerCase();
    const mimeExt = extFromMime && SAFE_EXT_PATTERN.test(extFromMime) ? extFromMime : undefined;
    const sourceExtMime = sourceExt
      ? (mediaMimeByFilename(`file.${sourceExt}`) ??
        Option.getOrUndefined(Mime.getType(`file.${sourceExt}`)))
      : undefined;
    const compatibleSourceExt = sourceExt && sourceExtMime === trustedMime ? sourceExt : undefined;
    return { type: trustedMime, storageExt: mimeExt ?? compatibleSourceExt ?? "bin" };
  }

  // 3. Source path extension
  if (sourceExt) {
    const known = ENTRY_BY_EXT.get(sourceExt);
    if (known) {
      return { type: known.mime, storageExt: known.ext };
    }
    const fallbackMime = Option.getOrUndefined(Mime.getType(`file.${sourceExt}`));
    if (fallbackMime) {
      return { type: fallbackMime, storageExt: sourceExt };
    }
  }

  // 4. Safe binary fallback
  return { type: "application/octet-stream", storageExt: "bin" };
}
