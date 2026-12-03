/**
 * [INPUT]: Sketch documents containing typed geometry and coverage buffers.
 * [OUTPUT]: A bounded binary codec for editable drawings.
 * [POS]: Keeps typed arrays intact between drawing sessions.
 * [PROTOCOL]: Update this header when making changes.
 */
import { SOURCE_BYTES as MAX_SOURCE_BYTES } from "./budget";
const arrays = {
  Float64Array,
  Float32Array,
  Int32Array,
  Uint32Array,
  Int16Array,
  Uint16Array,
  Int8Array,
  Uint8Array,
  Uint8ClampedArray,
};
const MAGIC = new TextEncoder().encode("BTPVAL01");
/** JSON contains structure only; raw buffers avoid a base64 expansion of the 16 MiB source budget. */
export function encodeSource(value: unknown): Uint8Array {
  const buffers: Uint8Array[] = [];
  const json = JSON.stringify(value, (_key, item: unknown) => {
    if (!ArrayBuffer.isView(item)) return item;
    const type = item.constructor.name;
    if (!Object.hasOwn(arrays, type)) throw new Error("SKETCH_INVALID_SOURCE");
    const index = buffers.length;
    buffers.push(new Uint8Array(item.buffer, item.byteOffset, item.byteLength));
    return { $pluginBinary: type, index };
  });
  if (json === undefined) throw new Error("SKETCH_INVALID_SOURCE");
  const header = new TextEncoder().encode(json);
  const size = 16 + header.length + buffers.reduce((total, bytes) => total + 4 + bytes.length, 0);
  if (size > MAX_SOURCE_BYTES || buffers.length > 65536) throw new Error("SKETCH_BUDGET");
  const bytes = new Uint8Array(size),
    view = new DataView(bytes.buffer);
  bytes.set(MAGIC);
  view.setUint32(8, header.length, true);
  view.setUint32(12, buffers.length, true);
  bytes.set(header, 16);
  let offset = 16 + header.length;
  for (const buffer of buffers) {
    view.setUint32(offset, buffer.length, true);
    offset += 4;
    bytes.set(buffer, offset);
    offset += buffer.length;
  }
  return bytes;
}
export function decodeSource(bytes: Uint8Array): unknown {
  if (
    bytes.length < 16 ||
    bytes.length > MAX_SOURCE_BYTES ||
    !MAGIC.every((byte, i) => byte === bytes[i])
  )
    throw new Error("SKETCH_INVALID_SOURCE");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    length = view.getUint32(8, true),
    count = view.getUint32(12, true);
  if (length > bytes.length - 16 || count > 65536) throw new Error("SKETCH_INVALID_SOURCE");
  const buffers: Uint8Array[] = [];
  let offset = 16 + length;
  for (let i = 0; i < count; i++) {
    if (offset + 4 > bytes.length) throw new Error("SKETCH_INVALID_SOURCE");
    const size = view.getUint32(offset, true);
    offset += 4;
    if (offset + size > bytes.length) throw new Error("SKETCH_INVALID_SOURCE");
    buffers.push(bytes.slice(offset, offset + size));
    offset += size;
  }
  if (offset !== bytes.length) throw new Error("SKETCH_INVALID_SOURCE");
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(16, 16 + length)),
    (_key, item: unknown) => {
      if (!item || typeof item !== "object" || !("$pluginBinary" in item)) return item;
      const binary = item as { $pluginBinary: string; index: number };
      if (
        Object.keys(binary).length !== 2 ||
        !Object.hasOwn(arrays, binary.$pluginBinary) ||
        !Number.isInteger(binary.index)
      )
        throw new Error("SKETCH_INVALID_SOURCE");
      const ctor = arrays[binary.$pluginBinary as keyof typeof arrays],
        data = buffers[binary.index];
      if (!data || data.byteLength % ctor.BYTES_PER_ELEMENT)
        throw new Error("SKETCH_INVALID_SOURCE");
      return new ctor(data.buffer as ArrayBuffer);
    },
  );
}
