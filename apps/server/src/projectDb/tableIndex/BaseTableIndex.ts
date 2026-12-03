/**
 * [INPUT]: A project root, its catalog, and table names carried by migrations.
 * [OUTPUT]: The on-disk Base table catalog and per-table sidebar state.
 * [POS]: Shared by ProjectDb writers and AppRegistry readers. Reads never open SQLite.
 * [PROTOCOL]: Update this header when making changes.
 */

// @effect-diagnostics nodeBuiltinImport:off -- Keep atomic index writes on the same filesystem.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { BaseTableIndexEntry, ProjectDbError } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import type { BaseCatalog } from "../worker/Connection.ts";
import { nameKey } from "../worker/SqlPolicy.ts";

export const baseIndexName = "base-index.json";
type Entry = typeof BaseTableIndexEntry.Type;
const BaseIndex = Schema.Struct({
  version: Schema.Literal(1),
  migrationId: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  tables: Schema.Array(BaseTableIndexEntry),
});
type BaseIndex = typeof BaseIndex.Type;
const decode = Schema.decodeUnknownSync(Schema.fromJsonString(BaseIndex));
const maxIndexBytes = 2 * 1024 * 1024;

async function indexPath(root: string) {
  const directory = NodePath.join(root, ".bottega");
  if (!(await NodeFSP.lstat(directory)).isDirectory())
    throw new Error("Invalid project data directory.");
  return NodePath.join(directory, baseIndexName);
}

async function readIndex(root: string): Promise<BaseIndex | undefined> {
  try {
    const file = await NodeFSP.open(
      await indexPath(root),
      NodeFS.constants.O_RDONLY | NodeFS.constants.O_NOFOLLOW | NodeFS.constants.O_NONBLOCK,
    );
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > maxIndexBytes) return;
      return decode(await file.readFile("utf8"));
    } finally {
      await file.close();
    }
  } catch {
    return;
  }
}

export async function readBaseIndex(root: string): Promise<readonly Entry[] | undefined> {
  return (await readIndex(root))?.tables;
}

async function save(root: string, index: BaseIndex) {
  const path = await indexPath(root);
  const temp = path + "." + NodeCrypto.randomUUID();
  const content = JSON.stringify(index) + "\n";
  if (Buffer.byteLength(content) > maxIndexBytes) {
    await NodeFSP.rm(path, { force: true });
    return;
  }
  try {
    await NodeFSP.writeFile(temp, content, { flag: "wx", mode: 0o600 });
    await NodeFSP.rename(temp, path);
  } finally {
    await NodeFSP.rm(temp, { force: true }).catch(() => undefined);
  }
}

export async function refreshBaseIndex(
  root: string,
  catalog: (afterMigration: number) => Promise<BaseCatalog>,
) {
  const previous = await readIndex(root);
  const { migrationId, tables: current, moves } = await catalog(previous?.migrationId ?? 0);
  const pins = new Set(
    previous?.tables.filter((row) => row.pinned).map((row) => nameKey(row.name)),
  );
  for (const migration of moves) {
    const destinations = migration.flatMap(({ from, to }) =>
      pins.delete(nameKey(from)) && to !== undefined ? [nameKey(to)] : [],
    );
    for (const name of destinations) pins.add(name);
  }
  const tables = current
    .filter(({ name }) => !nameKey(name).startsWith("_base_"))
    .map(({ name, description }) => ({ name, description, pinned: pins.has(nameKey(name)) }));
  if (
    previous?.migrationId !== migrationId ||
    JSON.stringify(previous.tables) !== JSON.stringify(tables)
  ) {
    await save(root, { version: 1, migrationId, tables });
  }
}

export async function setBaseTablePinned(root: string, name: string, pinned: boolean) {
  const index = await readIndex(root);
  const entry = index?.tables.find((table) => nameKey(table.name) === nameKey(name));
  if (!index || !entry) {
    throw new ProjectDbError({
      code: "invalid_request",
      message: "Open this table in Base before adding it to the sidebar.",
    });
  }
  if (entry.pinned !== pinned) {
    await save(root, {
      ...index,
      tables: index.tables.map((table) => (table === entry ? { ...table, pinned } : table)),
    });
  }
}
