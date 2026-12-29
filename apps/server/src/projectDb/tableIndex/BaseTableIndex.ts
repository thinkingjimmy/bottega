/**
 * [INPUT]: A project root, its catalog, and table names carried by migrations.
 * [OUTPUT]: The on-disk Base table catalog, its decoder and size limit, and per-table sidebar state.
 * [POS]: Shared by ProjectDb writers and AppRegistry readers. Reads never open SQLite.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- Keep atomic index writes and timestamps outside Effect clock.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { BaseTableIndexEntry, ProjectDbError } from "@t3tools/contracts/bottega";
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
export const decodeBaseIndex = Schema.decodeUnknownSync(Schema.fromJsonString(BaseIndex));
export const baseIndexMaxBytes = 2 * 1024 * 1024;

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
      if (!stat.isFile() || stat.size > baseIndexMaxBytes) return;
      return decodeBaseIndex(await file.readFile("utf8"));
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

export async function isBaseTablePinned(root: string, name: string): Promise<boolean> {
  const index = await readIndex(root);
  return (
    index?.tables.some((table) => nameKey(table.name) === nameKey(name) && table.pinned) ?? false
  );
}

async function save(root: string, index: BaseIndex) {
  const path = await indexPath(root);
  const temp = path + "." + NodeCrypto.randomUUID();
  const content = JSON.stringify(index) + "\n";
  if (Buffer.byteLength(content) > baseIndexMaxBytes) {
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
  options?: { readonly touchedTables?: ReadonlyArray<string> | undefined },
) {
  const previous = await readIndex(root);
  const { migrationId, tables: current, moves } = await catalog(previous?.migrationId ?? 0);
  const pins = new Set(
    previous?.tables.filter((row) => row.pinned).map((row) => nameKey(row.name)),
  );
  const touchedKeys = new Set((options?.touchedTables ?? []).map((name) => nameKey(name)));
  const renamedFrom = new Map<string, string>();
  const movedAwayKeys = new Set<string>();
  for (const migration of moves) {
    const destinations = migration.flatMap(({ from, to }) => {
      const fromKey = nameKey(from);
      movedAwayKeys.add(fromKey);
      if (to !== undefined) {
        const toKey = nameKey(to);
        touchedKeys.add(toKey);
        renamedFrom.set(toKey, fromKey);
      }
      return pins.delete(fromKey) && to !== undefined ? [nameKey(to)] : [];
    });
    for (const name of destinations) pins.add(name);
  }
  const previousByName = new Map((previous?.tables ?? []).map((row) => [nameKey(row.name), row]));
  const previousById = new Map(
    (previous?.tables ?? []).flatMap((row) => (row.tableId ? [[row.tableId, row] as const] : [])),
  );
  const now = new Date().toISOString();
  const tables = current
    .filter(({ name, hidden }) => !hidden && !nameKey(name).startsWith("_base_"))
    .map(({ name, description, tableId, createdAt, createdByThread }) => {
      const key = nameKey(name);
      const priorKey = renamedFrom.get(key);
      const trimmedTableId = tableId?.trim();
      const matchedById = trimmedTableId ? previousById.get(trimmedTableId) : undefined;
      const candidatePrior =
        matchedById ??
        (priorKey
          ? previousByName.get(priorKey)
          : movedAwayKeys.has(key)
            ? undefined
            : previousByName.get(key));
      const sameIdentity =
        candidatePrior !== undefined &&
        (trimmedTableId === undefined ||
          candidatePrior.tableId === undefined ||
          candidatePrior.tableId === trimmedTableId);
      const prior = sameIdentity ? candidatePrior : undefined;
      const resolvedTableId = trimmedTableId || prior?.tableId;
      const resolvedCreatedAt = createdAt ?? prior?.createdAt;
      const trimmedCreatedByThread = createdByThread?.trim();
      const resolvedCreatedByThread = trimmedCreatedByThread
        ? ThreadId.make(trimmedCreatedByThread)
        : prior?.createdByThread;
      const changed =
        !prior || prior.name !== name || prior.description !== description || touchedKeys.has(key);
      const updatedAt = changed
        ? resolvedCreatedAt
          ? now
          : prior?.updatedAt
        : (prior?.updatedAt ?? resolvedCreatedAt);
      const pinned =
        candidatePrior !== undefined && !sameIdentity
          ? false
          : matchedById !== undefined
            ? pins.has(key) || matchedById.pinned
            : pins.has(key);
      return {
        name,
        description,
        pinned,
        ...(resolvedTableId ? { tableId: resolvedTableId } : {}),
        ...(resolvedCreatedAt ? { createdAt: resolvedCreatedAt } : {}),
        ...(updatedAt ? { updatedAt } : {}),
        ...(resolvedCreatedByThread ? { createdByThread: resolvedCreatedByThread } : {}),
      };
    });
  if (
    previous?.migrationId !== migrationId ||
    JSON.stringify(previous.tables) !== JSON.stringify(tables)
  ) {
    await save(root, { version: 1, migrationId, tables });
  }
}

export async function touchBaseIndexTables(root: string, tableNames: ReadonlyArray<string>) {
  if (tableNames.length === 0) return;
  const index = await readIndex(root);
  if (!index) return;
  const touched = new Set(tableNames.map((name) => nameKey(name)));
  const now = new Date().toISOString();
  let modified = false;
  const tables = index.tables.map((table) => {
    if (!touched.has(nameKey(table.name))) return table;
    modified = true;
    return { ...table, updatedAt: now };
  });
  if (modified) {
    await save(root, { ...index, tables });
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
