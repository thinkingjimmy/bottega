/**
 * [INPUT]: A PNG and the drawing's binary source.
 * [OUTPUT]: An editable draft PNG, its original pixel-only PNG and its source.
 * [POS]: Shared drawing attachment format for the clients and the host.
 * [PROTOCOL]: Update this header when making changes.
 */
const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const sourceChunk = 0x62734b54; // bsKT is private, ancillary, and must be discarded after pixel edits.
const endChunk = 0x49454e44;
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function checksum(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function isSketchName(name: string) {
  return /^sketch-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.png$/i.test(name);
}

export function packSketchPng(pixels: Uint8Array, source: Uint8Array) {
  const end = pixels.length - 12;
  if (end < 8 || new DataView(pixels.buffer, pixels.byteOffset).getUint32(end + 4) !== endChunk) {
    throw new Error("SKETCH_EXPORT_FAILED");
  }
  const result = new Uint8Array(pixels.length + source.length + 12);
  const view = new DataView(result.buffer);
  result.set(pixels.subarray(0, end));
  view.setUint32(end, source.length);
  view.setUint32(end + 4, sourceChunk);
  result.set(source, end + 8);
  view.setUint32(
    end + 8 + source.length,
    checksum(result.subarray(end + 4, end + 8 + source.length)),
  );
  result.set(pixels.subarray(end), end + 12 + source.length);
  return result;
}

export function unpackSketchPng(bytes: Uint8Array) {
  if (!signature.every((value, i) => bytes[i] === value)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const next = offset + length + 12;
    if (next > bytes.length) return null;
    if (view.getUint32(offset + 4) === sourceChunk) {
      if (
        length === 0 ||
        next + 12 !== bytes.length ||
        view.getUint32(next) !== 0 ||
        view.getUint32(next + 4) !== endChunk ||
        checksum(bytes.subarray(offset + 4, next - 4)) !== view.getUint32(next - 4)
      )
        return null;
      const pixels = new Uint8Array(offset + 12);
      pixels.set(bytes.subarray(0, offset));
      pixels.set(bytes.subarray(next), offset);
      return { pixels, source: bytes.subarray(offset + 8, next - 4) };
    }
    if (view.getUint32(offset + 4) === endChunk) return null;
    offset = next;
  }
  return null;
}
