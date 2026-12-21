/**
 * [INPUT]: HTTP Range header strings and file byte sizes.
 * [OUTPUT]: Verifies RFC 9110 single-range parsing, 200 degradation, and 416 unsatisfiable bounds.
 * [POS]: Unit tests for shared server single byte-range parsing.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import { parseSingleByteRange } from "./byteRange.ts";

describe("parseSingleByteRange", () => {
  it("parses explicit, open-ended, suffix, and clamped single byte ranges", () => {
    expect(parseSingleByteRange("bytes=0-1023", 10_000n)).toEqual({
      _tag: "Range",
      offset: 0n,
      bytesToRead: 1024n,
      contentRange: "bytes 0-1023/10000",
    });

    expect(parseSingleByteRange("bytes=500-", 1000n)).toEqual({
      _tag: "Range",
      offset: 500n,
      bytesToRead: 500n,
      contentRange: "bytes 500-999/1000",
    });

    expect(parseSingleByteRange("bytes=-200", 1000n)).toEqual({
      _tag: "Range",
      offset: 800n,
      bytesToRead: 200n,
      contentRange: "bytes 800-999/1000",
    });

    expect(parseSingleByteRange("bytes=-5000", 1000n)).toEqual({
      _tag: "Range",
      offset: 0n,
      bytesToRead: 1000n,
      contentRange: "bytes 0-999/1000",
    });

    expect(parseSingleByteRange("bytes=900-2000", 1000n)).toEqual({
      _tag: "Range",
      offset: 900n,
      bytesToRead: 100n,
      contentRange: "bytes 900-999/1000",
    });

    expect(parseSingleByteRange("  BYTES=0-0  ", 1n)).toEqual({
      _tag: "Range",
      offset: 0n,
      bytesToRead: 1n,
      contentRange: "bytes 0-0/1",
    });
  });

  it.each([
    "",
    "bytes=-",
    "bytes=0-1,2-3",
    "bytes=10-5",
    "items=0-10",
    "bytes=abc-def",
    "bytes=0-10, 20-30",
  ])("returns null to degrade invalid or multi-range header %j to 200", (header) => {
    expect(parseSingleByteRange(header, 1000n)).toBeNull();
  });

  it("returns Unsatisfiable for empty files, out-of-bounds offsets, zero suffix, or unsafe integers", () => {
    expect(parseSingleByteRange("bytes=0-0", 0n)).toEqual({ _tag: "Unsatisfiable" });
    expect(parseSingleByteRange("bytes=-1", 0n)).toEqual({ _tag: "Unsatisfiable" });
    expect(parseSingleByteRange("bytes=1000-", 1000n)).toEqual({ _tag: "Unsatisfiable" });
    expect(parseSingleByteRange("bytes=1000-1005", 1000n)).toEqual({ _tag: "Unsatisfiable" });
    expect(parseSingleByteRange("bytes=-0", 1000n)).toEqual({ _tag: "Unsatisfiable" });

    const overSafe = BigInt(Number.MAX_SAFE_INTEGER) + 10n;
    expect(
      parseSingleByteRange(
        `bytes=${BigInt(Number.MAX_SAFE_INTEGER) + 1n}-${BigInt(Number.MAX_SAFE_INTEGER) + 5n}`,
        overSafe,
      ),
    ).toEqual({ _tag: "Unsatisfiable" });
    expect(parseSingleByteRange(`bytes=0-${BigInt(Number.MAX_SAFE_INTEGER)}`, overSafe)).toEqual({
      _tag: "Unsatisfiable",
    });
  });
});
