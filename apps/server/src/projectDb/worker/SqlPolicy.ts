/**
 * [INPUT]: node:sqlite, a timer, and the failure and cancellation services of the subprocess.
 * [OUTPUT]: makeSqlPolicy: SQL authorization, Base schema protection, the definition of Base's metadata tables, direct writes, touched tables, and busy retries.
 * [POS]: The SQL restrictions shared by Connection and Migrator. Runs inside the subprocess.
 * [PROTOCOL]: Update this header when making changes.
 */

import type * as NodeSqlite from "node:sqlite";
import type { SqlValue } from "@t3tools/contracts/bottega";
import type { Cancellation, Failures } from "./Host.ts";

interface SqlPolicyParts {
  readonly nameKey: typeof nameKey;
  readonly sqlite: typeof NodeSqlite;
  readonly sleep: (milliseconds: number) => Promise<unknown>;
  readonly failures: Failures;
  readonly cancellation: Cancellation;
}

type Mode = "query" | "exec" | "migrate" | "createTable";
type DirectWrite = { action: number; table: string };

// Changes.ts compares table names with this function on the main thread, and Host.ts sends it to
// the worker as source text.
export const nameKey = (name: string) => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

// Host.ts sends this function to the worker as source text. Use only its parameters and globals.
export function makeSqlPolicy({
  nameKey,
  sqlite: { constants: sqlite, DatabaseSync },
  sleep,
  failures: { fail },
  cancellation,
}: SqlPolicyParts) {
  // Each worker has one in-flight operation. Host.ts sets this from the
  // server-only IPC envelope before dispatch, never from a SQL payload.
  let caller: "host" | "app" | "agent" = "agent";
  let owners: Set<string> | undefined;
  const setCaller = (value: typeof caller) => {
    caller = value;
    owners = undefined;
  };
  // Read ownership before installing the SQLite authorizer. Never query the database from its callback.
  function readOwners(db: NodeSqlite.DatabaseSync) {
    if (owners) return;
    const names = new Set<string>();
    if (
      db
        .prepare("SELECT 1 FROM pragma_table_info('_bottega_tables') WHERE name='owner_source'")
        .get()
    ) {
      for (const row of db
        .prepare("SELECT name FROM _bottega_tables WHERE owner_source IS NOT NULL")
        .all()) {
        names.add(nameKey(String(row.name)));
      }
    }
    owners = names;
  }
  const ownedName = (name: string) =>
    /^app_[a-z][a-z0-9-]*__/iu.test(name) || owners?.has(nameKey(name)) === true;
  const assertWritable = (name: string) => {
    if (caller !== "host" && ownedName(name.trim()))
      throw fail("reserved_table", "Only the owner or Base can modify this table.");
  };
  const hidden = (name: string) => caller === "app" && ownedName(name);
  const isReserved = (name: string) => nameKey(name).startsWith("_bottega_");
  const unreadableReserved: ReadonlySet<string> = new Set([
    "_bottega_base_identity",
    "_bottega_base_write_ops",
    "_bottega_attachment_ops",
    "_bottega_row_revisions",
    "_bottega_guard_watch",
    "_bottega_db_meta",
    "_bottega_table_visibility",
    "_bottega_retention_policies",
  ]);
  const isRevisionTriggerAccess = (
    first: string | null,
    schema: string | null,
    origin: string | null,
  ) =>
    first !== null &&
    origin !== null &&
    origin.startsWith("_bottega_rev_") &&
    ((nameKey(first) === "_bottega_row_revisions" && schema === "main") ||
      (nameKey(first) === "_bottega_guard_watch" && schema === "temp"));
  const isInternal = (name: string) => nameKey(name).startsWith("sqlite_");
  const quoteIdentifier = (name: string) => '"' + name.replaceAll('"', '""') + '"';

  // Base, the use-base skill, and section 10.1 of docs/bottega/interfaces.md use this definition.
  const baseFieldsCreateSql = `CREATE TABLE IF NOT EXISTS _base_fields (
      table_name TEXT NOT NULL, column_name TEXT NOT NULL, kind TEXT NOT NULL,
      options TEXT, position INTEGER, hidden INTEGER NOT NULL DEFAULT 0,
      label TEXT,
      PRIMARY KEY (table_name, column_name)
    ) WITHOUT ROWID;`;
  const legacyBaseFieldsSql = `
    CREATE TABLE _base_fields (
      table_name TEXT NOT NULL, column_name TEXT NOT NULL, kind TEXT NOT NULL,
      options TEXT, position INTEGER, hidden INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (table_name, column_name)
    ) WITHOUT ROWID;`;
  const baseMetadataSql = `
    ${baseFieldsCreateSql}
    CREATE TABLE _base_views (
      id TEXT PRIMARY KEY, table_name TEXT NOT NULL, name TEXT NOT NULL,
      kind TEXT NOT NULL, config TEXT NOT NULL, position INTEGER NOT NULL
    );`;
  const tableShape = (database: NodeSqlite.DatabaseSync, name: string) =>
    JSON.stringify(
      [
        'SELECT name, type, "notnull", dflt_value, pk, hidden FROM pragma_table_xinfo(?)',
        "SELECT wr, strict FROM pragma_table_list WHERE schema = 'main' AND name = ?",
        "SELECT origin FROM pragma_index_list(?)",
        'SELECT "table", "from", "to" FROM pragma_foreign_key_list(?)',
      ].map((sql) => database.prepare(sql).all(name)),
    );
  let baseMetadataShapes: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  function isBaseMetadata(database: NodeSqlite.DatabaseSync, name: string): boolean {
    if (baseMetadataShapes === undefined) {
      const reference = new DatabaseSync(":memory:");
      const legacyReference = new DatabaseSync(":memory:");
      try {
        reference.exec(baseMetadataSql);
        legacyReference.exec(legacyBaseFieldsSql);
        baseMetadataShapes = new Map([
          [
            "_base_fields",
            new Set([
              tableShape(reference, "_base_fields"),
              tableShape(legacyReference, "_base_fields"),
            ]),
          ],
          ["_base_views", new Set([tableShape(reference, "_base_views")])],
        ]);
      } finally {
        reference.close();
        legacyReference.close();
      }
    }
    return baseMetadataShapes.get(name)?.has(tableShape(database, name)) ?? false;
  }

  function ensureBaseFieldsLabel(database: NodeSqlite.DatabaseSync): boolean {
    const exists = database
      .prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = '_base_fields'")
      .get();
    if (!exists) return false;
    const columns = database.prepare("SELECT name FROM pragma_table_info('_base_fields')").all();
    if (columns.some((column) => column.name === "label")) return false;
    database.exec("ALTER TABLE _base_fields ADD COLUMN label TEXT");
    return true;
  }

  function defaultBaseColumnKind(name: string, declaredType: string): string {
    const affinity = declaredType.trim().toUpperCase();
    if (/\bBOOL(?:EAN)?\b/.test(affinity)) return "checkbox";
    if (affinity.includes("INT") && (/^(?:is|has)_/i.test(name) || /^(?:is|has)[A-Z]/.test(name))) {
      return "checkbox";
    }
    if (/INT|REAL|FLOA|DOUB|NUMERIC|DECIMAL/.test(affinity)) return "number";
    if (/^(?:DATE|DATETIME|TIMESTAMP)$/.test(affinity)) return "date";
    if (/TEXT|CHAR|CLOB/.test(affinity)) {
      if (/^(?:date|day)$|_(?:at|date)$/i.test(name) || /[a-z](?:At|Date)$/.test(name)) {
        return "date";
      }
      if (
        /^(?:url|uri|link|website|homepage)$|_(?:url|uri|link)$/i.test(name) ||
        /[a-z](?:Url|URL|Uri|URI|Link)$/.test(name)
      ) {
        return "url";
      }
      if (
        /(?:^|_)(?:file|skill|script|doc|source|note|prompt)_path$|^(?:filepath|project_file)$/i.test(
          name,
        ) ||
        /^(?:file|skill|script|doc|source|note|prompt)Path$|[a-z](?:File|Skill|Script|Doc|Source|Note|Prompt)Path$|^projectFile$/.test(
          name,
        )
      ) {
        return "file";
      }
    }
    return "text";
  }

  async function retryBusy<A>(run: () => A | Promise<A>): Promise<A> {
    const deadline = performance.now() + 5_000;
    for (;;) {
      try {
        return await run();
      } catch (cause) {
        if (
          !(cause instanceof Error) ||
          !("errcode" in cause) ||
          typeof cause.errcode !== "number" ||
          (cause.errcode & 0xff) !== 5
        ) {
          throw cause;
        }
        const remaining = deadline - performance.now();
        if (remaining <= 0) throw cause;
        // Wait off the call stack between SQLITE_BUSY attempts so the thread can receive messages.
        await sleep(Math.min(remaining, 25));
      }
    }
  }

  async function inTransaction<A>(
    database: NodeSqlite.DatabaseSync,
    final: boolean,
    run: () => A,
  ): Promise<A> {
    database.exec("BEGIN IMMEDIATE");
    try {
      const result = run();
      await cancellation.commit(database, final);
      return result;
    } catch (cause) {
      // SQLite rolls back on its own for some conflict modes, including OR ROLLBACK.
      if (database.isTransaction) database.exec("ROLLBACK");
      throw cause;
    }
  }

  function singleStatement(sql: string): string {
    if (sql.includes("\0")) throw fail("invalid_request", "SQL cannot contain a NUL byte.");

    let terminator = -1;
    let firstToken = -1;
    let index = 0;
    while (index < sql.length) {
      const char = sql[index];
      if (char !== undefined && " \t\n\r\f\ufeff".includes(char)) {
        index++;
        continue;
      }
      const pair = sql.slice(index, index + 2);
      if (pair === "--") {
        const end = sql.indexOf("\n", index + 2);
        index = end === -1 ? sql.length : end + 1;
        continue;
      }
      if (pair === "/*") {
        const end = sql.indexOf("*/", index + 2);
        index = end === -1 ? sql.length : end + 2;
        continue;
      }
      if (terminator !== -1) throw fail("multiple_statements", "Pass one SQL statement per call.");
      if (char === ";") {
        terminator = index++;
        continue;
      }
      if (firstToken === -1) firstToken = index;
      index++;
      if (char === "'" || char === '"' || char === "`" || char === "[") {
        const closing = char === "[" ? "]" : char;
        while (index < sql.length) {
          if (sql[index++] !== closing) continue;
          if (char === "[" || sql[index] !== closing) break;
          index++;
        }
      }
    }

    if (firstToken === -1) throw fail("invalid_request", "Pass a SQL statement.");
    // EXPLAIN reports the same actions as its underlying statement without performing them.
    if (/^EXPLAIN\b/i.test(sql.slice(firstToken))) {
      throw fail("sql_not_allowed", "EXPLAIN is not supported here.");
    }
    return terminator === -1 ? sql : sql.slice(0, terminator);
  }

  function bindings(values: ReadonlyArray<typeof SqlValue.Type> = []) {
    const result: Array<number | string | null> = [];
    for (const value of values) {
      if (typeof value === "boolean") {
        result.push(Number(value));
      } else if (value === null || typeof value === "string" || Number.isFinite(value)) {
        result.push(value);
      } else {
        throw fail(
          "invalid_request",
          "SQL parameters must be strings, finite numbers, booleans, or null.",
        );
      }
    }
    return result;
  }

  const writes: ReadonlySet<number> = new Set([
    sqlite.SQLITE_INSERT,
    sqlite.SQLITE_UPDATE,
    sqlite.SQLITE_DELETE,
  ]);
  const changesTable: ReadonlySet<number> = new Set([
    sqlite.SQLITE_CREATE_TABLE,
    sqlite.SQLITE_DROP_TABLE,
    sqlite.SQLITE_CREATE_VIEW,
    sqlite.SQLITE_DROP_VIEW,
  ]);
  const changesObjectOnTable: ReadonlySet<number> = new Set([
    sqlite.SQLITE_CREATE_INDEX,
    sqlite.SQLITE_DROP_INDEX,
    sqlite.SQLITE_CREATE_TRIGGER,
    sqlite.SQLITE_DROP_TRIGGER,
    sqlite.SQLITE_ALTER_TABLE,
  ]);

  function withSqlPolicy<A>(
    database: NodeSqlite.DatabaseSync,
    mode: Mode,
    run: (getWrite: () => DirectWrite | undefined) => A,
    {
      readOnlyTables,
      writableTables,
      ownerSource,
      allowedTables,
      observeRead,
    }: {
      readOnlyTables?: ReadonlySet<string>;
      writableTables?: ReadonlySet<string>;
      ownerSource?: string;
      allowedTables?: ReadonlySet<string>;
      observeRead?: (table: string | null, origin: string | null) => void;
    } = {},
  ): { value: A; tables: Set<string>; changesTableLayout: boolean; alteredTable?: string } {
    const tables = new Set<string>();
    const created = new Set<string>();
    const droppedTables = new Set<string>();
    let denied: Error | undefined;
    let topLevelWrite: DirectWrite | undefined;
    let changesTableLayout = false;
    let alteredTable: string | undefined;
    const deny = (
      code: "reserved_table" | "sql_not_allowed" | "invalid_request",
      message: string,
    ) => {
      denied ??= fail(code, message);
      return sqlite.SQLITE_DENY;
    };
    const notAllowed = () =>
      deny("sql_not_allowed", "This operation does not allow that SQL statement.");
    const record = (name: string) => {
      if (!isInternal(name)) tables.add(name);
    };

    readOwners(database);
    const restricted = caller === "app" || ownerSource !== undefined;
    if (ownerSource !== undefined) {
      if (!allowedTables || !writableTables)
        throw fail("reserved_table", "Missing project App scope.");
      for (const name of new Set([...allowedTables, ...writableTables])) {
        if (
          !ownedName(name) ||
          !database
            .prepare("SELECT 1 FROM _bottega_tables WHERE name=? AND owner_source=?")
            .get(name, ownerSource)
        )
          throw fail("reserved_table", "Unknown table owner.");
      }
    }
    database.setAuthorizer((action, first, second, schema, origin) => {
      if (action === sqlite.SQLITE_FUNCTION) {
        return second === "load_extension" ? notAllowed() : sqlite.SQLITE_OK;
      }
      if (action === sqlite.SQLITE_READ) {
        if (first !== null && !isRevisionTriggerAccess(first, schema, origin)) {
          const name = nameKey(first);
          if (
            hidden(first) ||
            ((mode === "query" || mode === "exec") &&
              restricted &&
              (isInternal(first) ||
                isReserved(first) ||
                name.startsWith("pragma_") ||
                name.startsWith("_base_")))
          )
            return deny("reserved_table", "This App cannot read that table.");
        }
        if (
          first !== null &&
          unreadableReserved.has(nameKey(first)) &&
          !isRevisionTriggerAccess(first, schema, origin)
        ) {
          return deny("reserved_table", "Bottega manages that table.");
        }
        if (
          allowedTables !== undefined &&
          first !== null &&
          !isInternal(first) &&
          !isRevisionTriggerAccess(first, schema, origin) &&
          !allowedTables.has(nameKey(first))
        ) {
          return deny("reserved_table", "Access to this table is not permitted.");
        }
        if (!isRevisionTriggerAccess(first, schema, origin)) {
          observeRead?.(first, origin);
        }
        return sqlite.SQLITE_OK;
      }
      if (action === sqlite.SQLITE_SELECT || action === sqlite.SQLITE_RECURSIVE) {
        return sqlite.SQLITE_OK;
      }

      if (writes.has(action) && first !== null) {
        if (mode === "query") return notAllowed();
        if (isRevisionTriggerAccess(first, schema, origin)) {
          return sqlite.SQLITE_OK;
        }
        if (
          (ownedName(first) && caller !== "host" && !writableTables?.has(nameKey(first))) ||
          (writableTables !== undefined && !writableTables.has(nameKey(first))) ||
          (caller === "app" && nameKey(first).startsWith("_base_"))
        )
          return deny("reserved_table", "This caller cannot write that table.");
        if (isReserved(first)) return deny("reserved_table", "Bottega manages that table.");
        if (mode === "exec" && isInternal(first)) return notAllowed();
        if (mode === "createTable" && !isInternal(first) && !created.has(nameKey(first))) {
          return notAllowed();
        }
        if (schema !== "main" && !(mode === "migrate" && schema === "temp" && isInternal(first))) {
          return notAllowed();
        }
        record(first);
        if (origin === null) topLevelWrite ??= { action, table: first };
        return sqlite.SQLITE_OK;
      }

      const createsTable = action === sqlite.SQLITE_CREATE_TABLE;
      if (
        mode === "migrate" ||
        (mode === "createTable" && (createsTable || action === sqlite.SQLITE_CREATE_INDEX))
      ) {
        // SQLite checks STRICT column types internally as part of ALTER TABLE.
        if (
          alteredTable !== undefined &&
          action === sqlite.SQLITE_PRAGMA &&
          first === "quick_check" &&
          second === alteredTable &&
          schema === "main"
        ) {
          return sqlite.SQLITE_OK;
        }
        if (
          mode === "migrate" &&
          action === sqlite.SQLITE_DROP_TEMP_TRIGGER &&
          schema === "temp" &&
          first !== null &&
          first.startsWith("_bottega_rev_") &&
          second !== null &&
          droppedTables.has(nameKey(second))
        ) {
          return sqlite.SQLITE_OK;
        }
        if (action === sqlite.SQLITE_REINDEX)
          return first && ownedName(first) ? notAllowed() : sqlite.SQLITE_OK;
        const table = changesTable.has(action)
          ? first
          : changesObjectOnTable.has(action)
            ? second
            : null;
        const targetSchema = action === sqlite.SQLITE_ALTER_TABLE ? first : schema;
        if (table !== null && targetSchema === "main") {
          if (
            ownedName(table) ||
            isReserved(table) ||
            (first !== null && (isReserved(first) || ownedName(first)))
          ) {
            return deny("reserved_table", "Bottega manages that table.");
          }
          const key = nameKey(table);
          // The migrator rejects a new metadata table that differs from Base's definition.
          const setupMetadata =
            (key === "_base_fields" || key === "_base_views") &&
            (createsTable ||
              (action === sqlite.SQLITE_CREATE_INDEX &&
                created.has(key) &&
                first?.startsWith("sqlite_autoindex_")));
          if (key.startsWith("_base_") && !setupMetadata) {
            return deny("reserved_table", "Base manages that table.");
          }
          if (
            (action === sqlite.SQLITE_ALTER_TABLE || action === sqlite.SQLITE_DROP_TABLE) &&
            readOnlyTables?.has(key)
          ) {
            return deny(
              "invalid_request",
              "This table is read-only in Base because it has no primary key.",
            );
          }
          if (createsTable && !isInternal(table)) created.add(key);
          if (action === sqlite.SQLITE_DROP_TABLE) droppedTables.add(key);
          if (action === sqlite.SQLITE_ALTER_TABLE) alteredTable = table;
          changesTableLayout ||=
            createsTable ||
            action === sqlite.SQLITE_DROP_TABLE ||
            action === sqlite.SQLITE_ALTER_TABLE;
          record(table);
          return sqlite.SQLITE_OK;
        }
      }
      return notAllowed();
    });

    try {
      const value = run(() => topLevelWrite);
      return {
        value,
        tables,
        changesTableLayout,
        ...(alteredTable === undefined ? {} : { alteredTable }),
      };
    } catch (cause) {
      throw denied ?? cause;
    } finally {
      database.setAuthorizer(null);
    }
  }

  // The compiler can add private key and event columns, but callers can never name their tables.
  function baseRead<A>(
    db: NodeSqlite.DatabaseSync,
    table: string,
    columns: ReadonlySet<string>,
    events: boolean,
    read: () => A,
  ): A {
    const functions = new Set([
      "count",
      "sum",
      "avg",
      "max",
      "typeof",
      "hex",
      "coalesce",
      "json_array",
      "lower",
      "instr",
      "length",
      "row_number",
    ]);
    db.setAuthorizer((action, first, second, schema, origin) => {
      if (origin !== null) return sqlite.SQLITE_DENY;
      if (action === sqlite.SQLITE_SELECT) return sqlite.SQLITE_OK;
      if (action === sqlite.SQLITE_FUNCTION && second && functions.has(second))
        return sqlite.SQLITE_OK;
      if (
        action === sqlite.SQLITE_READ &&
        schema === "main" &&
        second !== null &&
        ((first === table && (columns.has(second) || second === "")) ||
          (first === "_bottega_row_revisions" &&
            ["table_id", "key_json", "revision"].includes(second)) ||
          (events && first === "x_views" && ["post_id", "seen_at"].includes(second)))
      )
        return sqlite.SQLITE_OK;
      return sqlite.SQLITE_DENY;
    });
    try {
      return read();
    } finally {
      db.setAuthorizer(null);
    }
  }
  return {
    baseRead,
    nameKey,
    setCaller,
    readOwners,
    assertWritable,
    ownedName,
    hidden,
    isReserved,
    isInternal,
    quoteIdentifier,
    isBaseMetadata,
    baseFieldsCreateSql,
    ensureBaseFieldsLabel,
    defaultBaseColumnKind,
    retryBusy,
    inTransaction,
    singleStatement,
    bindings,
    withSqlPolicy,
  };
}

export type SqlPolicy = ReturnType<typeof makeSqlPolicy>;
