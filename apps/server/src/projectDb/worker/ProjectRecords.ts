/**
 * [INPUT]: Host-selected v1 schema, effective path rules and a structured record request.
 * [OUTPUT]: Validated, revision-checked rows and an atomic first-use schema for one owner.
 * [POS]: ProjectDb SQLite worker. The package never supplies SQL or physical names.
 * [PROTOCOL]: Update this header when making changes.
 */
import type * as NodeSqlite from "node:sqlite";
import type {
  ProjectDirectoryRule,
  ProjectRecordRequest,
  ProjectRecordsResult,
} from "@t3tools/contracts/bottega";
import type { SqlPolicy } from "./SqlPolicy.ts";
import type { Failures } from "./Host.ts";
import type { inspectProjectTables, ProjectAppSchema } from "./ProjectAppTables.ts";
import type { RetentionEngine } from "./RetentionEngine.ts";
export interface ProjectRecordScope {
  readonly schema: ProjectAppSchema;
  readonly read: readonly ProjectDirectoryRule[];
  readonly write: readonly ProjectDirectoryRule[];
  readonly request: ProjectRecordRequest;
}

type Values = Record<string, string | number | null>;
// Used before opening a writable database and again inside the SQLite transaction.
// Host.ts serializes these functions, so all runtime dependencies are explicit.
export function recordPolicy(scope: ProjectRecordScope) {
  const { request, schema } = scope;
  const model = schema.tables.find((t) => t.name === request.table);
  function pathAllowed(value: unknown, rules: readonly ProjectDirectoryRule[]) {
    if (
      typeof value !== "string" ||
      value.includes("\\") ||
      value.includes("\0") ||
      value.includes(":") ||
      value.split("/").some((part) => !part || part.startsWith("."))
    )
      return false;
    let included = false,
      best = -1;
    for (const { directory, effect } of rules) {
      if (directory === "." || directory === value || value.startsWith(directory + "/")) {
        const depth = directory === "." ? 0 : directory.split("/").length;
        if (depth > best) {
          included = effect === "include";
          best = depth;
        }
      }
    }
    return included;
  }

  const format = schema.recordPaths;
  function readable(row: Values) {
    // A hidden recent path must not hide unrelated layout preferences.
    return row.last_lesson != null && !pathAllowed(row.last_lesson, scope.read)
      ? { ...row, last_lesson: null }
      : row;
  }
  function visible(row: Values, mutation = false) {
    for (const field of ["path", "lesson_path", "last_lesson"]) {
      const path = row[field];
      if (path == null) continue;
      if (
        !pathAllowed(path, scope.read) ||
        (mutation && field !== "last_lesson" && !pathAllowed(path, scope.write))
      )
        return false;
      if (
        format &&
        (typeof path !== "string" ||
          !path.startsWith(format.directory + "/") ||
          !path.endsWith(format.extension))
      )
        return false;
    }
    if (row.payload_json != null) {
      if (typeof row.payload_json !== "string") return false;
      // Decode JSON escapes before matching cross-lesson references, including CJK names.
      let allowed = true;
      try {
        JSON.parse(row.payload_json, (key, value: unknown) => {
          for (const text of typeof value === "string" ? [key, value] : [key]) {
            if (!format) continue;
            const prefix = format.directory + "/";
            let start = text.indexOf(prefix);
            while (start >= 0) {
              const end = text.indexOf(format.extension, start + prefix.length);
              if (end < 0) break;
              if (!pathAllowed(text.slice(start, end + format.extension.length), scope.read))
                allowed = false;
              start = text.indexOf(prefix, end + format.extension.length);
            }
          }
          return value;
        });
      } catch {
        return false;
      }
      if (!allowed) return false;
    }
    return true;
  }
  function validate() {
    if (!model || !schema.ownerSource || !scope.read.length) return "reserved_table";
    if (request.operation !== "put" && request.operation !== "delete") return;
    if (!scope.write.length) return "reserved_table";
    const { key } = request.args;
    if (!visible({ [model.primaryKey]: key }, true)) return "reserved_table";
    if (request.operation === "delete") return;
    const { values } = request.args;
    if (
      Object.keys(values).some((name) => !model.columns.some((c) => c.name === name)) ||
      (Object.hasOwn(values, model.primaryKey) && values[model.primaryKey] !== key)
    )
      return "invalid_request";
    if (!visible({ ...values, [model.primaryKey]: key }, true)) return "reserved_table";
    for (const c of model.columns) {
      if (c.name === model.primaryKey || c.name === "draft_rev") continue;
      const v = values[c.name];
      if (v == null && c.nullable) continue;
      if (
        c.type === "TEXT"
          ? typeof v !== "string"
          : typeof v !== "number" ||
            !Number.isFinite(v) ||
            (c.type === "INTEGER" && !Number.isSafeInteger(v))
      )
        return "invalid_request";
    }
    return;
  }
  return { visible, validate, readable };
}

export function projectRecords(
  db: NodeSqlite.DatabaseSync,
  scope: ProjectRecordScope,
  access: ReturnType<typeof recordPolicy>,
  policy: SqlPolicy,
  fail: Failures["fail"],
  inspect: typeof inspectProjectTables,
  newId: () => string,
  hash: (s: string) => string,
  retention: RetentionEngine,
): ProjectRecordsResult & {
  readonly committed?: { readonly tables: string[]; readonly schemaChanged: boolean };
} {
  const { schema, request } = scope;
  const { nameKey, quoteIdentifier: q } = policy;
  const model = schema.tables.find((t) => t.name === request.table);
  const denied = () => fail("reserved_table", "The App cannot access that table or record.");
  const invalid = () => fail("invalid_request", "Invalid App record.");
  const conflict = () => fail("conflict", "The record has changed. Reload before saving.");
  const writing = request.operation === "put" || request.operation === "delete";
  if (!model || !schema.ownerSource || !scope.read.length || (writing && !scope.write.length))
    throw denied();
  const { visible, validate, readable } = access;
  const code = validate();
  if (code) throw code === "reserved_table" ? denied() : invalid();
  const physical = (logical: string) => {
    const prefix = nameKey(schema.packageId) + "_";
    return (
      "app_" +
      nameKey(schema.packageId) +
      "__" +
      (nameKey(logical).startsWith(prefix)
        ? nameKey(logical).slice(prefix.length)
        : nameKey(logical))
    );
  };
  const table = physical(model.name);
  // oxlint-disable-next-line effecttsgo/global-date -- The serialized SQLite worker has no Effect clock.
  const now = new Date().toISOString();
  const status = inspect(db, schema, nameKey);
  if (status === "conflict") throw denied();
  if (status === "memory") {
    if (!writing) return { storage: "memory", records: [] };
    if (request.operation !== "put" || request.args.expectedRevision !== null) throw conflict();
    for (const catalog of ["_bottega_tables", "_bottega_trashed_tables"]) {
      if (!db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name='owner_source'").get(catalog))
        db.exec("ALTER TABLE " + q(catalog) + " ADD COLUMN owner_source TEXT");
    }
    db.exec(
      "CREATE TABLE IF NOT EXISTS _bottega_project_app_schemas (owner_source TEXT PRIMARY KEY,package_id TEXT NOT NULL UNIQUE,schema_version INTEGER NOT NULL)",
    );
    db.prepare("INSERT INTO _bottega_project_app_schemas VALUES(?,?,1)").run(
      schema.ownerSource,
      schema.packageId,
    );
    for (const spec of schema.tables) {
      const name = physical(spec.name);
      const columns = spec.columns.map((c) => {
        if (!["TEXT", "INTEGER", "REAL"].includes(c.type)) throw invalid();
        return (
          q(c.name) +
          " " +
          c.type +
          (c.nullable ? "" : " NOT NULL") +
          (c.name === spec.primaryKey ? " PRIMARY KEY" : "")
        );
      });
      db.exec("CREATE TABLE " + q(name) + " (" + columns.join(",") + ")");
      const id = newId();
      db.prepare(
        "INSERT INTO _bottega_tables(name,description,group_label,table_id,created_by_app,created_at,owner_source) VALUES(?,?,?,?,?,?,?)",
      ).run(name, spec.name, schema.packageId, id, schema.packageId, now, schema.ownerSource);
      db.prepare("INSERT INTO _bottega_table_identity (table_id,table_epoch) VALUES (?,0)").run(id);
    }
    if (inspect(db, schema, nameKey) !== "project") throw denied();
  }
  const acl = {
    allowedTables: new Set([table]),
    writableTables: new Set(writing ? [table] : []),
    ownerSource: schema.ownerSource,
  };
  const read = <A>(fn: () => A) => policy.withSqlPolicy(db, "query", fn, acl).value;
  const write = <A>(fn: () => A) => policy.withSqlPolicy(db, "exec", fn, acl);
  const keyField = model.primaryKey;
  const select =
    "SELECT " + model.columns.map((c) => q(c.name)).join(",") + " FROM main." + q(table);
  const where = " WHERE " + q(keyField) + " = ?";
  const record = (row: Values) => ({
    key: String(row[keyField]),
    values: readable(row),
    revision: hash(JSON.stringify([schema.ownerSource, table, row])),
  });
  const records: Array<ProjectRecordsResult["records"][number]> = [];
  if (request.operation === "page") {
    const limit = request.args.limit ?? 50;
    read(() => {
      for (const entry of db
        .prepare(select + " WHERE " + q(keyField) + " > ? ORDER BY " + q(keyField))
        .iterate(request.args.after ?? "")) {
        const row = entry as Values;
        if (!visible(readable(row))) continue;
        records.push(record(row));
        if (records.length > limit) break;
      }
    });
    return {
      storage: "project",
      records: records.slice(0, limit),
      hasMore: records.length > limit,
    };
  }
  const { key } = request.args;
  const find = () => read(() => db.prepare(select + where).get(key) as Values | undefined);
  const old = find();
  if (request.operation === "get")
    return { storage: "project", records: old && visible(readable(old)) ? [record(old)] : [] };
  if (old && !visible(readable(old), true)) throw denied();
  if ((old ? record(old).revision : null) !== request.args.expectedRevision) throw conflict();
  if (request.operation === "delete") {
    if (
      write(() => db.prepare("DELETE FROM main." + q(table) + where).run(key)).value.changes !== 1
    )
      throw conflict();
  } else {
    const values = request.args.values;
    const row: Values = { ...values, [keyField]: key };
    if (model.columns.some((c) => c.name === "draft_rev")) row.draft_rev = newId();
    if (old && old.lesson_path !== undefined && old.lesson_path !== row.lesson_path)
      throw conflict();
    if (
      old &&
      model.primaryKey === "request_id" &&
      (old.status !== "pending" ||
        ["base_revision", "input_hash", "task_kind", "selection_hash", "fn_version"].some(
          (k) => old[k] !== row[k],
        ))
    )
      throw conflict();
    const fields = model.columns.filter((c) => c.name !== keyField);
    const args = fields.map((c) => row[c.name] ?? null);
    const sql = old
      ? "UPDATE main." +
        q(table) +
        " SET " +
        (fields.length
          ? fields.map((c) => q(c.name) + "=?").join(",")
          : q(keyField) + "=" + q(keyField)) +
        where
      : "INSERT INTO main." +
        q(table) +
        " (" +
        [...fields.map((c) => q(c.name)), q(keyField)].join(",") +
        ") VALUES (" +
        [...args, key].map(() => "?").join(",") +
        ")";
    if (write(() => db.prepare(sql).run(...args, key)).value.changes !== 1) throw conflict();
    const saved = find();
    if (!saved || !visible(saved, true)) throw denied();
    records.push(record(saved));
  }
  retention.bumpDataVersion(db, now);
  // Publish precisely the tables from this transaction, after commit.
  const schemaChanged = status === "memory";
  const tables = schemaChanged ? schema.tables.map((t) => physical(t.name)) : [table];
  return { storage: "project", records, committed: { tables, schemaChanged } };
}
