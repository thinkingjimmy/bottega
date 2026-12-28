/**
 * [INPUT]: A host-verified v1 table definition and a private read view of the project database.
 * [OUTPUT]: Storage availability, with conflicts kept separate from empty legacy databases.
 * [POS]: ProjectDb worker. A name alone never establishes ownership.
 * [PROTOCOL]: Update this header when making changes.
 */
import type * as NodeSqlite from "node:sqlite";
import type { ProjectTable } from "../../bottega/installedApps/OfficialAppAllowlist.ts";

export interface ProjectAppSchema {
  readonly packageId: string;
  readonly recordPaths?: { readonly directory: string; readonly extension: string } | undefined;
  readonly ownerSource: string;
  readonly tables: readonly ProjectTable[];
}
export type ProjectAppStorage = "memory" | "project" | "conflict";

// Host.ts passes this function to the worker as source. Keep its dependencies explicit.
export function inspectProjectTables(
  db: NodeSqlite.DatabaseSync,
  schema: ProjectAppSchema,
  key: (name: string) => string,
): ProjectAppStorage {
  const prefix = "app_" + key(schema.packageId) + "__";
  const logicalPrefix = key(schema.packageId) + "_";
  const physical = (table: ProjectTable) => {
    const name = key(table.name);
    return prefix + (name.startsWith(logicalPrefix) ? name.slice(logicalPrefix.length) : name);
  };
  const owned = new Set(schema.tables.map(physical));
  if (owned.size === 0 || owned.size !== schema.tables.length) return "conflict";
  const objects = db
    .prepare("SELECT name,type FROM main.sqlite_schema WHERE type IN ('table','view')")
    .all();
  const exists = (name: string) => objects.some((row) => row.type === "table" && row.name === name);
  const reserved = (name: unknown) => typeof name === "string" && key(name).startsWith(prefix);
  const actual = objects.filter((row) => reserved(row.name));
  const columns = (table: string) =>
    db.prepare("SELECT * FROM pragma_table_xinfo(?) ORDER BY cid").all(table);
  const hasOwner = (table: string) =>
    exists(table) && columns(table).some((col) => col.name === "owner_source");
  const catalog = "_bottega_tables",
    trash = "_bottega_trashed_tables";
  const catalogOwned = hasOwner(catalog),
    trashOwned = hasOwner(trash);
  // Old projects can lack either catalog or either column. Don't mention a
  // missing column in a prepared statement, even in an unevaluated SQL branch.
  if (exists(trash)) {
    const rows = db
      .prepare(
        "SELECT original_name,trashed_name" +
          (trashOwned ? ",owner_source" : "") +
          " FROM _bottega_trashed_tables",
      )
      .all();
    if (
      rows.some(
        (row) =>
          reserved(row.original_name) ||
          reserved(row.trashed_name) ||
          row.owner_source === schema.ownerSource,
      )
    )
      return "conflict";
  }
  const entries = exists(catalog)
    ? db
        .prepare(
          "SELECT name" + (catalogOwned ? ",owner_source,table_id" : "") + " FROM _bottega_tables",
        )
        .all()
    : [];
  const candidates = entries.filter(
    (row) => reserved(row.name) || row.owner_source === schema.ownerSource,
  );
  if (exists("_bottega_project_app_schemas")) {
    const registered = db
      .prepare("SELECT * FROM _bottega_project_app_schemas WHERE owner_source=? OR package_id=?")
      .all(schema.ownerSource, schema.packageId);
    if (registered.length || actual.length || candidates.length) {
      const row = registered[0];
      if (
        registered.length !== 1 ||
        row?.owner_source !== schema.ownerSource ||
        row.package_id !== schema.packageId ||
        row.schema_version !== 1 ||
        !actual.length
      )
        return "conflict";
    }
  }
  if (!actual.length && !candidates.length) return "memory";
  if (
    !catalogOwned ||
    !trashOwned ||
    actual.length !== owned.size ||
    candidates.length !== owned.size
  )
    return "conflict";
  for (const table of schema.tables) {
    const name = physical(table);
    const row = candidates.find((entry) => entry.name === name);
    if (
      !exists(name) ||
      row?.owner_source !== schema.ownerSource ||
      !row.table_id ||
      entries.filter((entry) => entry.table_id === row.table_id).length !== 1
    )
      return "conflict";
    const fields = columns(name);
    if (fields.length !== table.columns.length) return "conflict";
    for (const [index, field] of table.columns.entries()) {
      const col = fields[index];
      if (
        !col ||
        col.name !== field.name ||
        col.type !== field.type ||
        col.hidden !== 0 ||
        col.dflt_value !== null ||
        col.pk !== (field.name === table.primaryKey ? 1 : 0) ||
        col.notnull !== (field.nullable ? 0 : 1)
      )
        return "conflict";
    }
    if (
      db.prepare("SELECT 1 FROM pragma_foreign_key_list(?) LIMIT 1").get(name) ||
      db
        .prepare("SELECT 1 FROM main.sqlite_schema WHERE type='trigger' AND tbl_name=? LIMIT 1")
        .get(name)
    )
      return "conflict";
  }
  return "project";
}
