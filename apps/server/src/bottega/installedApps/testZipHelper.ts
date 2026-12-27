/**
 * [INPUT]: Test archive entries (name, content, optional Unix mode & deflate flag).
 * [OUTPUT]: Standards-compliant ZIP buffers with optional adversarial metadata (symlinks, traversal paths, duplicates, high-ratio deflate) for BundleVerifier and InstalledAppService tests.
 * [POS]: Test-only zero-dependency ZIP writer for Stage 3 verification suites.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeZlib from "node:zlib";

export interface TestZipEntry {
  readonly name: string;
  readonly content: string | Buffer;
  /** Optional Unix file mode shifted into externalFileAttributes (e.g. 0o120777 for symlink). */
  readonly unixMode?: number | undefined;
  readonly deflate?: boolean | undefined;
}

function crc32(bytes: Buffer): number {
  return NodeZlib.crc32(bytes) >>> 0;
}

export function buildTestZip(entries: readonly TestZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, "utf8");
    const rawBytes = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(entry.content, "utf8");
    const useDeflate = entry.deflate === true;
    const dataBytes = useDeflate ? NodeZlib.deflateRawSync(rawBytes) : rawBytes;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(rawBytes);
    const unixMode = entry.unixMode ?? 0o100644;
    const externalAttrs = (unixMode << 16) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 flag
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0, 12); // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBytes.byteLength, 18);
    local.writeUInt32LE(rawBytes.byteLength, 22);
    local.writeUInt16LE(nameBytes.byteLength, 26);
    local.writeUInt16LE(0, 28); // extra length
    localParts.push(local, nameBytes, dataBytes);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // central file header signature
    central.writeUInt16LE((3 << 8) | 20, 4); // version made by: Unix
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 flag
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBytes.byteLength, 20);
    central.writeUInt32LE(rawBytes.byteLength, 24);
    central.writeUInt16LE(nameBytes.byteLength, 28);
    central.writeUInt16LE(0, 30); // extra length
    central.writeUInt16LE(0, 32); // comment length
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(externalAttrs, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBytes);

    offset += local.byteLength + nameBytes.byteLength + dataBytes.byteLength;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.byteLength, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}
