/**
 * [INPUT]: Host ledger, a managed SQLite path and the writer's last observed generation.
 * [OUTPUT]: A generation for field and row identities that survives verified clean reopens.
 * [POS]: Covers the gap between managed connections where SQLite data_version cannot be compared.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- Compare native file identities and nanosecond stamps alongside the worker lifecycle.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

const hash = (value: string) => NodeCrypto.createHash("sha256").update(value).digest("hex");

function stamp(filename: string) {
  const parts: string[] = [];
  for (const suffix of ["", "-wal"]) {
    const file = NodeFS.lstatSync(filename + suffix, { bigint: true, throwIfNoEntry: false });
    if (!file && suffix) continue;
    if (!file?.isFile()) return null;
    parts.push([file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs].join(","));
  }
  return hash(parts.join("/"));
}

export type BaseFileTracker = ReturnType<typeof makeBaseFileTracker>;
export function makeBaseFileTracker(sql: SqlClient.SqlClient) {
  return async (directory: string) => {
    const filename = NodePath.join(directory, "data.db");
    const key = hash(filename);
    const owner = NodeCrypto.randomUUID();
    const previous = stamp(filename);
    // A crash or an unverified close leaves the stamp empty. The next open must rotate.
    const [lease] = await Effect.runPromise(sql<{ generation: string }>`
      INSERT INTO bottega_base_files(path_hash,owner,generation,stamp)
        VALUES(${key},${owner},${NodeCrypto.randomUUID()},NULL)
      ON CONFLICT(path_hash) DO UPDATE SET owner=excluded.owner,stamp=NULL,
        generation=CASE WHEN stamp=${previous} THEN generation ELSE excluded.generation END
      RETURNING generation`);
    return {
      generation: lease!.generation,
      async finish(verify: () => Promise<string | null>) {
        const before = stamp(filename);
        const generation = await verify();
        if (!generation || !before || before !== stamp(filename)) return;
        await Effect.runPromise(sql`UPDATE bottega_base_files SET generation=${generation},stamp=${before}
          WHERE path_hash=${key} AND owner=${owner}`);
      },
    };
  };
}
