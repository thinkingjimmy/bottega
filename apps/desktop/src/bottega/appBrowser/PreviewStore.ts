/**
 * [INPUT]: Bounded, rasterized card previews and a host-selected App and browser profile.
 * [OUTPUT]: Opaque per-image references and offline images from a disposable desktop cache.
 * [POS]: App Browser main process only. No URLs, post IDs or decryption keys in the cache.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect has no AES-GCM implementation.
import * as NodeCrypto from "node:crypto";
import * as NodeSqlite from "node:sqlite";

const MAX_ENTRY_BYTES = 1024 * 1024;
const MAX_ENTRIES = 2048;
const OVERHEAD = 12 + 16; // Nonce and authentication tag.

function format(bytes: Uint8Array) {
  const header = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(12, bytes.byteLength));
  if (header.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "png";
  if (header.toString("latin1", 0, 4) === "RIFF" && header.toString("latin1", 8) === "WEBP")
    return "webp";
  return null;
}

// The only copy of the key travels with the preview in the App's private records.
// A clear, deletion or retention trim therefore needs no second database transaction.
function id(scope: string, key: Buffer) {
  return NodeCrypto.createHash("sha256").update(scope).update(key).digest();
}

export function createPreviewStore(path: string, capacity = 128 * 1024 * 1024) {
  let db: NodeSqlite.DatabaseSync | undefined;
  function open() {
    if (db) return db;
    const connection = new NodeSqlite.DatabaseSync(path);
    try {
      // Cache loss on an unclean shutdown is harmless. Do not fsync on every card.
      connection.exec(`
        PRAGMA synchronous = OFF;
        CREATE TABLE IF NOT EXISTS previews (id BLOB UNIQUE, image BLOB NOT NULL);
      `);
      db = connection;
      return db;
    } catch (error) {
      connection.close();
      throw error;
    }
  }
  return {
    save(scope: string, bytes: Uint8Array): string | null {
      if (
        bytes.byteLength > MAX_ENTRY_BYTES ||
        bytes.byteLength + OVERHEAD > capacity ||
        !format(bytes)
      )
        return null;
      try {
        const key = NodeCrypto.randomBytes(32);
        const iv = NodeCrypto.randomBytes(12);
        const cipher = NodeCrypto.createCipheriv("aes-256-gcm", key, iv);
        const image = Buffer.concat([
          iv,
          cipher.update(bytes),
          cipher.final(),
          cipher.getAuthTag(),
        ]);
        const cache = open();
        cache.exec("BEGIN IMMEDIATE");
        cache.prepare("INSERT INTO previews VALUES (?, ?)").run(id(scope, key), image);
        cache
          .prepare(`DELETE FROM previews WHERE rowid IN (
          SELECT rowid FROM (
            SELECT rowid, row_number() OVER newest AS position,
              sum(length(image)) OVER newest AS total
            FROM previews WINDOW newest AS (ORDER BY rowid DESC)
          ) WHERE position > ? OR total > ?
        )`)
          .run(MAX_ENTRIES, capacity);
        cache.exec("COMMIT");
        return key.toString("base64url");
      } catch {
        if (db?.isTransaction) db.exec("ROLLBACK");
        return null;
      }
    },
    read(scope: string, ref: string): string | null {
      if (!/^[a-zA-Z0-9_-]{43}$/.test(ref)) return null;
      try {
        const key = Buffer.from(ref, "base64url");
        const image = open()
          .prepare("SELECT image FROM previews WHERE id = ?")
          .get(id(scope, key))?.image;
        if (!(image instanceof Uint8Array)) return null;
        const decipher = NodeCrypto.createDecipheriv("aes-256-gcm", key, image.subarray(0, 12));
        decipher.setAuthTag(image.subarray(-16));
        const bytes = Buffer.concat([decipher.update(image.subarray(12, -16)), decipher.final()]);
        return "data:image/" + format(bytes) + ";base64," + bytes.toString("base64");
      } catch {
        return null;
      }
    },
    close() {
      db?.close();
      db = undefined;
    },
  };
}
