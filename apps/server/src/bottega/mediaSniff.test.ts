/**
 * [INPUT]: Media filenames, magic byte headers, and fallback metadata hints.
 * [OUTPUT]: Verifies bidirectional MIME/extension mapping and 32-byte magic sniffing precedence.
 * [POS]: Unit tests for shared server media type detection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import { mediaMimeByFilename, sniffMediaType } from "./mediaSniff.ts";

function ascii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function ftypBox(majorBrand: string, compatibleBrands: readonly string[] = []): Uint8Array {
  const size = 16 + compatibleBrands.length * 4;
  const bytes = new Uint8Array(Math.max(size, 32));
  bytes[3] = size;
  bytes.set(ascii("ftyp"), 4);
  bytes.set(ascii(majorBrand.padEnd(4, " ").slice(0, 4)), 8);
  let offset = 16;
  for (const brand of compatibleBrands) {
    if (offset + 4 > bytes.length) break;
    bytes.set(ascii(brand.padEnd(4, " ").slice(0, 4)), offset);
    offset += 4;
  }
  return bytes;
}

function riffBox(fourCc: string): Uint8Array {
  const bytes = new Uint8Array(16);
  bytes.set(ascii("RIFF"), 0);
  bytes.set(ascii(fourCc), 8);
  return bytes;
}

describe("mediaMimeByFilename", () => {
  it.each([
    ["frame.png", "image/png"],
    ["frame.jpg", "image/jpeg"],
    ["frame.JPEG", "image/jpeg"],
    ["anim.gif", "image/gif"],
    ["photo.webp", "image/webp"],
    ["still.avif", "image/avif"],
    ["bitmap.bmp", "image/bmp"],
    ["vector.svg", "image/svg+xml"],
    ["iphone.heic", "image/heic"],
    ["clip.mp4", "video/mp4"],
    ["camera.mov", "video/quicktime"],
    ["recording.webm", "video/webm"],
    ["apple.m4v", "video/x-m4v"],
    ["voice.mp3", "audio/mpeg"],
    ["sfx.wav", "audio/wav"],
    ["music.ogg", "audio/ogg"],
    ["master.flac", "audio/flac"],
    ["path/to/MASTER.FLAC", "audio/flac"],
    ["podcast.m4a", "audio/mp4"],
    ["stream.aac", "audio/aac"],
  ])("maps %s to %s", (filename, expected) => {
    expect(mediaMimeByFilename(filename)).toBe(expected);
  });

  it("returns undefined for dotfiles, extensionless names, and unknown extensions", () => {
    expect(mediaMimeByFilename(".flac")).toBeUndefined();
    expect(mediaMimeByFilename("README")).toBeUndefined();
    expect(mediaMimeByFilename("archive.unknownext")).toBeUndefined();
  });
});

describe("sniffMediaType", () => {
  it.each([
    [
      "PNG",
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]),
      { type: "image/png", storageExt: "png" },
    ],
    [
      "JPEG",
      Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
      { type: "image/jpeg", storageExt: "jpg" },
    ],
    ["GIF87a", ascii("GIF87a\x01\x00"), { type: "image/gif", storageExt: "gif" }],
    ["GIF89a", ascii("GIF89a\x01\x00"), { type: "image/gif", storageExt: "gif" }],
    ["WebP", riffBox("WEBP"), { type: "image/webp", storageExt: "webp" }],
    ["AVIF major", ftypBox("avif"), { type: "image/avif", storageExt: "avif" }],
    ["AVIF compat", ftypBox("mif1", ["avif", "miaf"]), { type: "image/avif", storageExt: "avif" }],
    [
      "BMP",
      Uint8Array.from([
        0x42, 0x4d, 0x36, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x36, 0x00, 0x00, 0x00,
      ]),
      { type: "image/bmp", storageExt: "bmp" },
    ],
    [
      "SVG",
      ascii('  <svg xmlns="http://www.w3.org/2000/svg">'),
      { type: "image/svg+xml", storageExt: "svg" },
    ],
    [
      "SVG with UTF-8 BOM",
      Uint8Array.from([0xef, 0xbb, 0xbf, ...ascii("<svg viewBox='0 0 10 10'>")]),
      { type: "image/svg+xml", storageExt: "svg" },
    ],
    ["HEIC major", ftypBox("heic"), { type: "image/heic", storageExt: "heic" }],
    ["HEIC compat", ftypBox("mif1", ["heic"]), { type: "image/heic", storageExt: "heic" }],
    ["MP4 isom", ftypBox("isom", ["iso2", "avc1"]), { type: "video/mp4", storageExt: "mp4" }],
    ["MOV qt", ftypBox("qt  "), { type: "video/quicktime", storageExt: "mov" }],
    [
      "WebM EBML with doctype",
      Uint8Array.from([
        0x1a,
        0x45,
        0xdf,
        0xa3,
        0x9f,
        0x42,
        0x86,
        0x81,
        0x01,
        0x42,
        0x82,
        0x84,
        ...ascii("webm"),
      ]),
      { type: "video/webm", storageExt: "webm" },
    ],
    [
      "WebM EBML truncated at 32 bytes before doctype",
      Uint8Array.from([
        0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f, 0x42, 0x86, 0x81,
        0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81, 0x04, 0x42, 0xf3, 0x81, 0x08, 0x42, 0x82,
        0x84, 0x77,
      ]),
      { type: "video/webm", storageExt: "webm" },
    ],
    ["M4V", ftypBox("M4V "), { type: "video/x-m4v", storageExt: "m4v" }],
    [
      "MP3 ID3",
      Uint8Array.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10]),
      { type: "audio/mpeg", storageExt: "mp3" },
    ],
    [
      "MP3 raw frame",
      Uint8Array.from([0xff, 0xfb, 0x90, 0x64, 0x00, 0x00]),
      { type: "audio/mpeg", storageExt: "mp3" },
    ],
    ["WAV", riffBox("WAVE"), { type: "audio/wav", storageExt: "wav" }],
    ["Ogg", ascii("OggS\x00\x02\x00\x00"), { type: "audio/ogg", storageExt: "ogg" }],
    ["FLAC", ascii("fLaC\x00\x00\x00\x22"), { type: "audio/flac", storageExt: "flac" }],
    ["M4A", ftypBox("M4A "), { type: "audio/mp4", storageExt: "m4a" }],
    [
      "AAC ADTS",
      Uint8Array.from([0xff, 0xf1, 0x50, 0x80, 0x02, 0x1f, 0xfc]),
      { type: "audio/aac", storageExt: "aac" },
    ],
  ])("detects %s from the first 32 bytes", (_label, bytes, expected) => {
    expect(sniffMediaType(bytes.subarray(0, 32))).toEqual(expected);
  });

  it("does not misclassify plain text starting with BM as BMP", () => {
    expect(sniffMediaType(ascii("BM: benchmark notes for release 1.0"))).toEqual({
      type: "application/octet-stream",
      storageExt: "bin",
    });
  });

  it("follows magic -> trustedMimeType -> sourcePath -> application/octet-stream precedence", () => {
    const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const unknownBytes = Uint8Array.from([0x01, 0x02, 0x03, 0x04]);

    // Magic overrides conflicting trustedMimeType and sourcePath extension.
    expect(
      sniffMediaType(pngBytes, {
        trustedMimeType: "video/mp4",
        sourcePath: "/workspace/misleading.txt",
      }),
    ).toEqual({ type: "image/png", storageExt: "png" });

    // Trusted metadata overrides sourcePath extension when magic does not match.
    expect(
      sniffMediaType(unknownBytes, {
        trustedMimeType: "audio/x-flac; codecs=flac",
        sourcePath: "/workspace/blob.dat",
      }),
    ).toEqual({ type: "audio/flac", storageExt: "flac" });

    // Ambiguous ISO BMFF canonicalizes MIME aliases and prefers trusted MIME over conflicting extensions.
    expect(
      sniffMediaType(ftypBox("isom", ["iso2"]), {
        trustedMimeType: "audio/x-m4a",
        sourcePath: "/workspace/voice.bin",
      }),
    ).toEqual({ type: "audio/mp4", storageExt: "m4a" });
    expect(
      sniffMediaType(ftypBox("isom", ["iso2"]), {
        trustedMimeType: "video/mp4",
        sourcePath: "/workspace/misnamed.m4a",
      }),
    ).toEqual({ type: "video/mp4", storageExt: "mp4" });

    // Trusted audio/webm overrides video/webm heuristic for EBML regardless of .webm/.mkv extension.
    const ebmlBytes = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
    expect(
      sniffMediaType(ebmlBytes, {
        trustedMimeType: "audio/webm",
        sourcePath: "/workspace/voice.webm",
      }),
    ).toEqual({ type: "audio/webm", storageExt: "weba" });
    expect(
      sniffMediaType(ebmlBytes, {
        trustedMimeType: "audio/webm",
        sourcePath: "/workspace/voice.mkv",
      }),
    ).toEqual({ type: "audio/webm", storageExt: "weba" });

    // Trusted non-table MIME prefers its own extension (or bin) over a conflicting media extension.
    expect(
      sniffMediaType(unknownBytes, {
        trustedMimeType: "application/pdf",
        sourcePath: "/workspace/report.mp4",
      }),
    ).toEqual({ type: "application/pdf", storageExt: "pdf" });
    expect(
      sniffMediaType(unknownBytes, {
        trustedMimeType: "application/x-custom-blob",
        sourcePath: "/workspace/report.mp4",
      }),
    ).toEqual({ type: "application/x-custom-blob", storageExt: "bin" });

    // Generic application/octet-stream falls through to sourcePath extension.
    expect(
      sniffMediaType(unknownBytes, {
        trustedMimeType: "application/octet-stream",
        sourcePath: "/workspace/audio/track.FLAC",
      }),
    ).toEqual({ type: "audio/flac", storageExt: "flac" });

    // Source path canonicalizes alias extensions like .jpeg -> jpg.
    expect(
      sniffMediaType(unknownBytes, {
        sourcePath: "/workspace/images/shot.jpeg",
      }),
    ).toEqual({ type: "image/jpeg", storageExt: "jpg" });

    // Non-media known MIME from sourcePath preserves its extension.
    expect(
      sniffMediaType(unknownBytes, {
        sourcePath: "/workspace/docs/report.pdf",
      }),
    ).toEqual({ type: "application/pdf", storageExt: "pdf" });

    // Unknown bytes with no matching hints fall back to application/octet-stream + bin.
    expect(
      sniffMediaType(unknownBytes, {
        sourcePath: "/workspace/opaque.unknownext",
      }),
    ).toEqual({ type: "application/octet-stream", storageExt: "bin" });
  });
});
