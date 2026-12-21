/**
 * [INPUT]: An HTTP Range header value and the entity byte size.
 * [OUTPUT]: Parsed single byte range (206), Unsatisfiable marker (416), or null to degrade to 200.
 * [POS]: Shared RFC 9110 single-range parser used by AppAssets and HTTP asset serving.
 * [PROTOCOL]: Update this header when making changes.
 */

export type ByteRangeResult =
  | {
      readonly _tag: "Range";
      readonly offset: bigint;
      readonly bytesToRead: bigint;
      readonly contentRange: string;
    }
  | { readonly _tag: "Unsatisfiable" };

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Parses a single RFC 9110 byte range header.
 * Returns null for invalid syntax, multi-range headers, or last < first (caller degrades to 200).
 * Returns Unsatisfiable for empty files, out-of-range offsets, bytes=-0, or values exceeding JS safe integers (416).
 */
export function parseSingleByteRange(header: string, size: bigint): ByteRangeResult | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const first = match[1] ? BigInt(match[1]) : null;
  const last = match[2] ? BigInt(match[2]) : null;
  if (first !== null && last !== null && last < first) return null;
  if (size <= 0n || (first !== null && first >= size) || (first === null && last === 0n)) {
    return { _tag: "Unsatisfiable" };
  }
  const start = first ?? (last! >= size ? 0n : size - last!);
  const end = first === null || last === null || last >= size ? size - 1n : last;
  const bytesToRead = end - start + 1n;
  if (start > MAX_SAFE_BIGINT || end > MAX_SAFE_BIGINT || bytesToRead > MAX_SAFE_BIGINT) {
    return { _tag: "Unsatisfiable" };
  }
  return {
    _tag: "Range",
    offset: start,
    bytesToRead,
    contentRange: `bytes ${start}-${end}/${size}`,
  };
}
