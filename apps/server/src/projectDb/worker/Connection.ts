/**
 * [INPUT]: node:sqlite, node:path, the SQL policy, and the file and failure services of the subprocess.
 * [OUTPUT]: makeConnection serves versioned reads, verified record references, inserts with persisted-key checks, guarded deletes, consistent table catalogs, and in-memory check copies.
 * [POS]: Owns the SQLite connections of one project. Runs inside the subprocess beside Migrator.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- Native SQLite opens the database and records trash timestamps in a subprocess without an Effect clock.
import type * as NodePath from "node:path";
import type * as NodeSqlite from "node:sqlite";
import type {
  ProjectDbExecInput,
  ProjectDbExecResult,
  ProjectDbQueryInput,
  ProjectDbQueryResult,
  ProjectDbTablesResult,
  SqlValue,
} from "@t3tools/contracts";
import type { Failures, Files } from "./Host.ts";
import type { TableMove } from "./Migrator.ts";
import type { SqlPolicy } from "./SqlPolicy.ts";

interface ConnectionParts {
  readonly path: typeof NodePath;
  readonly sqlite: typeof NodeSqlite;
  readonly policy: SqlPolicy;
  readonly files: Files;
  readonly failures: Failures;
  readonly newConnectionId: () => string;
}

export type QueryInput = Omit<ProjectDbQueryInput, "projectId">;
export type ExecInput = Omit<ProjectDbExecInput, "projectId" | "source">;
export interface ExecResult extends ProjectDbExecResult {
  readonly tables: ReadonlyArray<string>;
}

export interface BaseCatalog {
  readonly migrationId: number;
  readonly tables: ReadonlyArray<{
    readonly name: string;
    readonly description: string;
    readonly tableId?: string;
    readonly createdAt?: string;
    readonly createdByThread?: string;
  }>;
  readonly moves: ReadonlyArray<ReadonlyArray<TableMove>>;
}

export interface TrashTableInput {
  readonly name: string;
  readonly wasPinned: boolean;
}

export interface TrashTableResult {
  readonly trashId: string;
  readonly name: string;
  readonly wasPinned: boolean;
}

export interface RestoreTableInput {
  readonly trashId: string;
}

export interface RestoreTableResult {
  readonly name: string;
  readonly wasPinned: boolean;
}

// Host.ts sends this function to the worker as source text. Use only its parameters and globals.
export function makeConnection({
  path,
  sqlite,
  policy,
  files,
  failures: { fail },
  newConnectionId,
}: ConnectionParts) {
  const tableChanged = Symbol("tableChanged");
  const missingPrimaryKey = Symbol("missingPrimaryKey");
  const initializeSchema = `
    CREATE TABLE IF NOT EXISTS _bottega_tables (
      name              TEXT PRIMARY KEY,
      description       TEXT NOT NULL,
      group_label       TEXT,
      table_id          TEXT,
      created_by_thread TEXT,
      created_by_app    TEXT,
      created_at        TEXT NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS _bottega_migrations (
      id         INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      sha256     TEXT NOT NULL,
      source     TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS _bottega_table_moves (
      migration_id INTEGER PRIMARY KEY REFERENCES _bottega_migrations(id),
      moves        TEXT NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS _bottega_trashed_tables (
      id                TEXT PRIMARY KEY,
      original_name     TEXT NOT NULL,
      trashed_name      TEXT NOT NULL UNIQUE,
      description       TEXT NOT NULL,
      group_label       TEXT,
      table_id          TEXT,
      created_by_thread TEXT,
      created_by_app    TEXT,
      created_at        TEXT NOT NULL,
      was_pinned        INTEGER NOT NULL DEFAULT 0,
      trashed_at        TEXT NOT NULL
    ) WITHOUT ROWID;
  `;

  function ensureTableIds(db: NodeSqlite.DatabaseSync) {
    for (const table of ["_bottega_tables", "_bottega_trashed_tables"]) {
      const columns = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all();
      if (!columns.some((column) => column.name === "table_id")) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN table_id TEXT`);
      }
    }
    const missing = db
      .prepare("SELECT name FROM _bottega_tables WHERE table_id IS NULL OR table_id = ''")
      .all();
    if (missing.length > 0) {
      const assign = db.prepare("UPDATE _bottega_tables SET table_id = ? WHERE name = ?");
      for (const row of missing) {
        assign.run(newConnectionId(), String(row.name));
      }
    }
  }

  function safeInteger(value: number | bigint): number | string {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : value.toString();
  }

  function sqlValue(value: NodeSqlite.SQLOutputValue): typeof SqlValue.Type {
    if (value instanceof Uint8Array) return Buffer.from(value).toString("base64");
    if (typeof value === "bigint") return safeInteger(value);
    if (typeof value === "number" && !Number.isFinite(value)) return String(value);
    return value;
  }

  function catalog(db: NodeSqlite.DatabaseSync, afterMigration: number): BaseCatalog {
    // The catalog and its rename history must describe the same SQLite snapshot.
    db.exec("BEGIN");
    try {
      const latest = db.prepare("SELECT max(id) AS id FROM _bottega_migrations").get()?.id;
      const moves = db
        .prepare(
          "SELECT moves FROM _bottega_table_moves WHERE migration_id > ? ORDER BY migration_id",
        )
        .all(afterMigration)
        .map(({ moves }) => JSON.parse(String(moves)) as readonly TableMove[]);
      const tables = db
        .prepare(`
          SELECT s.name, coalesce(c.description, '') AS description, c.table_id AS tableId, c.created_at AS createdAt, c.created_by_thread AS createdByThread
          FROM sqlite_schema s LEFT JOIN _bottega_tables c ON c.name = s.name
          WHERE s.type = 'table' ORDER BY s.name COLLATE NOCASE, s.name
        `)
        .all()
        .flatMap(({ name, description, tableId, createdAt, createdByThread }) => {
          const table = String(name);
          return policy.isReserved(table) || policy.isInternal(table)
            ? []
            : [
                {
                  name: table,
                  description: String(description),
                  ...(typeof tableId === "string" && tableId ? { tableId } : {}),
                  ...(typeof createdAt === "string" && createdAt ? { createdAt } : {}),
                  ...(typeof createdByThread === "string" && createdByThread
                    ? { createdByThread }
                    : {}),
                },
              ];
        });
      return { migrationId: Number(latest ?? 0), tables, moves };
    } finally {
      db.exec("ROLLBACK");
    }
  }

  function query(db: NodeSqlite.DatabaseSync, input: QueryInput): ProjectDbQueryResult {
    const { limit = 100, offset = 0 } = input;
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    ) {
      throw fail("invalid_request", "Use a limit from 1 to 500 and a nonnegative offset.");
    }
    const sql = policy.singleStatement(input.sql);
    const params = policy.bindings(input.params);
    let origin:
      | {
          columns: NodeSqlite.StatementColumnMetadata[];
          row: Record<string, NodeSqlite.SQLOutputValue>;
        }
      | undefined;
    let direct = true;
    let source: string | null = null;
    const observeRead = (table: string | null, origin: string | null) => {
      if (origin || (source && source !== table)) direct = false;
      source = table;
    };
    const result = policy.withSqlPolicy(
      db,
      "query",
      () => {
        const stmt = db.prepare(sql);
        stmt.setReadBigInts(true);
        const rows: Array<Record<string, typeof SqlValue.Type>> = [];
        let remaining = offset;
        for (const row of stmt.iterate(...params)) {
          if (remaining > 0) {
            remaining--;
            continue;
          }
          if (rows.length === limit) return { rows, hasMore: true };
          if (input.withRecord && !offset && !rows.length)
            origin = { columns: stmt.columns(), row };
          rows.push(
            Object.fromEntries(Object.entries(row).map(([name, value]) => [name, sqlValue(value)])),
          );
        }
        return { rows, hasMore: false };
      },
      input.withRecord ? { observeRead } : {},
    ).value;
    if (!direct || !origin || result.hasMore || result.rows.length !== 1) return result;
    // Compound queries can report the first SELECT's column origins for another table's row.
    const syntax = sql.replace(
      /'(?:[^']|'')*'|"(?:""|[^"])*"|`[^`]*`|\[[^\]]*\]|--[^\r\n]*|\/\*[\s\S]*?\*\//g,
      " ",
    );
    if (
      !/^\s*SELECT\b/i.test(syntax) ||
      /\b(?:union|intersect|except|join|group|having|distinct|over)\b/i.test(syntax) ||
      syntax.match(/\bselect\b/gi)?.length !== 1 ||
      /[,()]/.test(syntax.split(/\bfrom\b/i)[1]?.split(/\b(?:where|order|limit)\b/i)[0] ?? "")
    )
      return result;
    const record = recordFromResult(db, origin.columns, origin.row);
    return record ? { ...result, record } : result;
  }

  function recordFromResult(
    db: NodeSqlite.DatabaseSync,
    columns: NodeSqlite.StatementColumnMetadata[],
    row: Record<string, NodeSqlite.SQLOutputValue>,
  ) {
    const table = columns[0]?.table;
    if (
      !table ||
      policy.isInternal(table) ||
      policy.isReserved(table) ||
      columns.some(
        (field) => field.database !== "main" || field.table !== table || !field.column,
      ) ||
      new Set(columns.map((field) => field.name)).size !== columns.length
    )
      return;
    const fields = readTableColumns(db)(table).key;
    if (!fields.length) return;
    const key: Array<NonNullable<ProjectDbQueryResult["record"]>["key"][number]> = [];
    for (const field of fields) {
      const column = String(field.name);
      const source = columns.find((entry) => entry.column === column);
      const value = source && row[source.name];
      if (value == null) return;
      if (typeof value === "bigint")
        key.push({ column, storage: "integer", value: safeInteger(value) });
      else if (typeof value === "number")
        key.push({
          column,
          storage: "real",
          value: Number.isFinite(value) ? value : String(value),
        });
      else if (typeof value === "string") key.push({ column, storage: "text", value });
      else key.push({ column, storage: "blob", value: Buffer.from(value).toString("base64") });
    }
    return { table, key };
  }

  function recordWrite(
    db: NodeSqlite.DatabaseSync,
    sql: string,
    params: ReturnType<SqlPolicy["bindings"]>,
  ) {
    const plan = policy.withSqlPolicy(db, "exec", (directWrite) => {
      const stmt = db.prepare(sql);
      const target = directWrite();
      if (!target || target.action === sqlite.constants.SQLITE_DELETE) return;
      const returning = stmt.columns();
      if (!returning.length) {
        // Avoid buffering RETURNING keys for bulk writes. SQLite still determines the actual row count.
        const steps = db.prepare("EXPLAIN QUERY PLAN " + sql).all(...params);
        if (
          steps.length &&
          !(
            steps.length === 1 &&
            /^SEARCH .* \([^()]*=\?(?: AND [^()]*=\?)*\)$/.test(String(steps[0]?.detail))
          )
        )
          return;
      }
      return { table: target.table, returning };
    }).value;
    if (!plan || policy.isReserved(plan.table) || policy.isInternal(plan.table)) return;
    // AFTER triggers can replace or move the record that RETURNING identifies.
    if (
      db
        .prepare(
          "SELECT 1 FROM main.sqlite_schema WHERE type = 'trigger' AND tbl_name = ? COLLATE NOCASE",
        )
        .get(plan.table)
    )
      return;
    const ordinary = db
      .prepare(
        "SELECT 1 FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND name = ? COLLATE NOCASE",
      )
      .get(plan.table);
    if (!ordinary) return;
    if (plan.returning.length) return sql;
    const key = readTableColumns(db)(plan.table).key;
    if (key.length)
      return (
        sql +
        "\nRETURNING " +
        key.map((field) => policy.quoteIdentifier(String(field.name))).join(", ")
      );
    return;
  }

  function readTableColumns(db: NodeSqlite.DatabaseSync) {
    const columns = db.prepare(
      "SELECT name, type, \"notnull\", pk, dflt_value, hidden FROM pragma_table_xinfo(?, 'main') WHERE hidden <> 1",
    );
    const indexedKey = db.prepare("SELECT 1 FROM pragma_index_list(?, 'main') WHERE origin = 'pk'");
    return (table: string) => {
      const fields = columns.all(table);
      const key = fields.filter((column) => Number(column.pk) > 0);
      const rowIdAlias =
        key.length === 1 &&
        String(key[0]?.type).toUpperCase() === "INTEGER" &&
        indexedKey.get(table) === undefined
          ? String(key[0]?.name)
          : undefined;
      return { fields, key, rowIdAlias };
    };
  }

  function relocatedKeyCheck(
    db: NodeSqlite.DatabaseSync,
    table: string,
    columns: string[],
    rowId: string | undefined,
    requireGrowth: boolean,
  ) {
    const rows = requireGrowth ? db.prepare(`SELECT count(*) AS total FROM ${table}`) : undefined;
    const before = Number(rows?.get()?.total ?? 0);
    const unusable = columns
      .map((column) => `${column} IS NULL OR ${column} COLLATE BINARY IS ''`)
      .join(" OR ");
    const keys = db.prepare(
      `SELECT ${rowId ? policy.quoteIdentifier(rowId) : columns.join(", ")} FROM ${table} WHERE ${unusable}`,
    );
    keys.setReadBigInts(true);
    function identity(row: Record<string, NodeSqlite.SQLOutputValue>) {
      return JSON.stringify(
        Object.values(row).map((value) => [
          value instanceof Uint8Array ? "blob" : typeof value,
          sqlValue(value),
        ]),
      );
    }
    const existing = new Map<string, number>();
    for (const row of keys.iterate()) {
      const key = identity(row);
      existing.set(key, (existing.get(key) ?? 0) + 1);
    }
    return () => {
      if (rows && Number(rows.get()?.total) <= before) return false;
      for (const row of keys.iterate()) {
        const key = identity(row);
        const count = existing.get(key) ?? 0;
        if (!count) return false;
        existing.set(key, count - 1);
      }
      return true;
    };
  }

  const usableKey = (row: Record<string, NodeSqlite.SQLOutputValue>) =>
    Object.values(row).every((value) => value !== null && value !== "");

  function insertedKeyCheck(
    db: NodeSqlite.DatabaseSync,
    name: string,
    kind: "insert" | "insertBatch",
  ) {
    const batch = kind === "insertBatch";
    const info = db
      .prepare(
        "SELECT type, wr FROM pragma_table_list WHERE schema = 'main' AND name = ? COLLATE NOCASE",
      )
      .get(name);
    const { fields, key, rowIdAlias } = readTableColumns(db)(name);
    if (batch && !key.length) throw missingPrimaryKey;
    if (info?.type !== "table" || !key.length) {
      throw fail("invalid_request", "Choose an ordinary table with a primary key.");
    }
    const occupied = new Set(fields.map(({ name }) => policy.nameKey(String(name))));
    const rowId =
      info.wr === 0
        ? (rowIdAlias ?? ["rowid", "_rowid_", "oid"].find((alias) => !occupied.has(alias)))
        : undefined;
    const names = key.map((column) => String(column.name));
    const columns = names.map(policy.quoteIdentifier);
    const table = `main.${policy.quoteIdentifier(name)}`;
    const projection = columns.join(", ");
    const hasTriggers = db
      .prepare(
        "SELECT 1 FROM main.sqlite_schema WHERE type = 'trigger' AND tbl_name = ? COLLATE NOCASE LIMIT 1",
      )
      .get(name);
    if (batch && !hasTriggers) {
      return { returning: `\nRETURNING ${projection}`, checkEachReturnedKey: true };
    }
    // A trigger can change the rowid or primary key used for the lookup.
    const checkRelocated = hasTriggers
      ? relocatedKeyCheck(db, table, columns, rowId, !batch)
      : undefined;
    const identity = rowId
      ? `${policy.quoteIdentifier(rowId)} IS ?`
      : columns.map((column) => `${column} COLLATE BINARY IS ?`).join(" AND ");
    const read = db.prepare(`SELECT ${projection} FROM ${table} WHERE ${identity} LIMIT 1`);
    read.setReadBigInts(true);
    if (batch) {
      return {
        returning: `\nRETURNING ${rowId ? `${policy.quoteIdentifier(rowId)} AS rowid` : projection}`,
        readFinalKey: (row: Record<string, NodeSqlite.SQLOutputValue>) =>
          rowId ? read.get(row.rowid!) : read.get(...names.map((name) => row[name]!)),
        hasKey: checkRelocated,
      };
    }
    return {
      returning: rowId ? "" : `\nRETURNING ${projection}`,
      checkEachReturnedKey: false,
      hasKey(
        lastRowid: number | bigint,
        returned: Record<string, NodeSqlite.SQLOutputValue> | undefined,
      ) {
        const row = rowId
          ? read.get(lastRowid)
          : returned && read.get(...names.map((name) => returned[name]!));
        if (row) {
          const usable = usableKey(row);
          if (rowId || usable) return usable;
        }
        return checkRelocated?.() ?? false;
      },
    };
  }

  function statementStats(db: NodeSqlite.DatabaseSync) {
    const stats = db.prepare("SELECT changes() AS changes, last_insert_rowid() AS rowid");
    stats.setReadBigInts(true);
    const row = stats.get() as { changes: bigint; rowid: bigint };
    return { changes: row.changes, lastInsertRowid: row.rowid };
  }

  async function exec(
    db: NodeSqlite.DatabaseSync,
    input: ExecInput,
    tableVersion: (table: string) => string,
  ): Promise<ExecResult> {
    const statement = policy.singleStatement(input.sql);
    const params = policy.bindings(input.params);
    const { guard } = input;
    try {
      const result = await policy.inTransaction(db, true, () => {
        if (guard?.kind === "delete" && guard.version !== tableVersion(guard.table)) {
          throw tableChanged;
        }
        const inserted =
          guard && guard.kind !== "delete"
            ? insertedKeyCheck(db, guard.table, guard.kind)
            : undefined;
        const capture = input.withRecord && !guard ? recordWrite(db, statement, params) : undefined;
        const write = policy.withSqlPolicy(db, "exec", (directWrite) => {
          const stmt = db.prepare(capture ?? statement + (inserted?.returning ?? ""));
          const target = directWrite();
          if (!target) {
            throw fail("sql_not_allowed", "Use INSERT, UPDATE, or DELETE to write data.");
          }
          if (
            guard &&
            (target.action !==
              (guard.kind === "delete"
                ? sqlite.constants.SQLITE_DELETE
                : sqlite.constants.SQLITE_INSERT) ||
              policy.nameKey(target.table) !== policy.nameKey(guard.table))
          ) {
            throw fail("invalid_request", "The statement must write to the table in the guard.");
          }
          stmt.setReadBigInts(true);
          if (capture) {
            let first: Record<string, NodeSqlite.SQLOutputValue> | undefined;
            let count = 0;
            for (const row of stmt.iterate(...params)) {
              if (++count === 1) first = row;
            }
            return {
              stats: statementStats(db),
              origin: count === 1 && first ? { columns: stmt.columns(), row: first } : undefined,
            };
          }
          if (inserted?.returning) {
            if (inserted.readFinalKey) {
              const identities = stmt.all(...params);
              for (const identity of identities) {
                const key = inserted.readFinalKey(identity);
                if (key && !usableKey(key)) throw missingPrimaryKey;
              }
              return { stats: statementStats(db) };
            }
            let returned: Record<string, NodeSqlite.SQLOutputValue> | undefined;
            for (const row of stmt.iterate(...params)) {
              if (inserted.checkEachReturnedKey) {
                if (!usableKey(row)) throw missingPrimaryKey;
                continue;
              }
              if (returned) throw fail("invalid_request", "Insert one record per guarded write.");
              returned = row;
            }
            return { stats: statementStats(db), returned };
          }
          return { stats: stmt.run(...params) };
        });
        const { stats, returned } = write.value;
        if (
          input.expectedChanges !== undefined &&
          Number(stats.changes) !== input.expectedChanges
        ) {
          if (guard?.kind === "delete") throw tableChanged;
          throw fail("invalid_request", "The write did not change the expected number of rows.");
        }
        if (inserted?.hasKey && Number(stats.changes) > 0) {
          if (guard?.kind === "insert" && Number(stats.changes) !== 1)
            throw fail("invalid_request", "Insert one record per guarded write.");
          // RETURNING sees the row before AFTER triggers change it.
          if (!inserted.hasKey(stats.lastInsertRowid, returned)) throw missingPrimaryKey;
        }
        const origin = write.value.origin;
        const record =
          origin && Number(stats.changes) === 1
            ? recordFromResult(db, origin.columns, origin.row)
            : undefined;
        return { stats, tables: write.tables, record };
      });
      return {
        changes: Number(result.stats.changes),
        lastInsertRowid: safeInteger(result.stats.lastInsertRowid),
        ...(result.record ? { record: result.record } : {}),
        tables: [...result.tables].sort(),
      };
    } catch (cause) {
      const rejected =
        cause === tableChanged
          ? "table_changed"
          : cause === missingPrimaryKey
            ? "missing_primary_key"
            : undefined;
      if (!rejected) throw cause;
      return { changes: 0, lastInsertRowid: 0, tables: [], rejected };
    }
  }

  function sqlReferencesTable(sql: string, targetName: string): boolean {
    const targetKey = policy.nameKey(targetName);
    const tablePositionKeywords = new Set(["from", "join", "into", "update", "on", "table"]);
    const clauseTerminators = new Set([
      "where",
      "group",
      "order",
      "having",
      "limit",
      "union",
      "except",
      "intersect",
      "select",
      "set",
      "values",
    ]);
    let expectTable = false;
    let inFromClause = false;
    let i = 0;
    while (i < sql.length) {
      const ch = sql[i]!;
      const next = sql[i + 1];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      // Skip line comments (-- ...)
      if (ch === "-" && next === "-") {
        i += 2;
        while (i < sql.length && sql[i] !== "\n") i += 1;
        continue;
      }
      // Skip block comments (/* ... */)
      if (ch === "/" && next === "*") {
        i += 2;
        while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i += 1;
        i += 2;
        continue;
      }
      // Single-quoted token: SQLite treats 'table' as a table reference in table positions (FROM/JOIN/INTO/UPDATE/ON/TABLE or comma in FROM),
      // while ordinary string literals like SELECT 'teams' AS label are not table dependencies.
      if (ch === "'") {
        i += 1;
        let ident = "";
        while (i < sql.length) {
          if (sql[i] === "'") {
            if (sql[i + 1] === "'") {
              ident += "'";
              i += 2;
            } else {
              i += 1;
              break;
            }
          } else {
            ident += sql[i];
            i += 1;
          }
        }
        if (expectTable && policy.nameKey(ident) === targetKey) return true;
        expectTable = false;
        continue;
      }
      // Double-quoted or backtick-quoted identifier
      if (ch === '"' || ch === "`") {
        const quote = ch;
        i += 1;
        let ident = "";
        while (i < sql.length) {
          if (sql[i] === quote) {
            if (sql[i + 1] === quote) {
              ident += quote;
              i += 2;
            } else {
              i += 1;
              break;
            }
          } else {
            ident += sql[i];
            i += 1;
          }
        }
        if (policy.nameKey(ident) === targetKey) return true;
        expectTable = false;
        continue;
      }
      // Bracket-quoted identifier ([...])
      if (ch === "[") {
        i += 1;
        let ident = "";
        while (i < sql.length && sql[i] !== "]") {
          ident += sql[i];
          i += 1;
        }
        if (sql[i] === "]") i += 1;
        if (policy.nameKey(ident) === targetKey) return true;
        expectTable = false;
        continue;
      }
      // Unquoted identifier / keyword
      if (/[A-Za-z_\u0080-\uffff]/.test(ch)) {
        let end = i + 1;
        while (end < sql.length && /[A-Za-z0-9_$\u0080-\uffff]/.test(sql[end]!)) end += 1;
        const word = sql.slice(i, end);
        const lower = word.toLowerCase();
        if (policy.nameKey(word) === targetKey) return true;
        if (tablePositionKeywords.has(lower)) {
          expectTable = true;
          if (lower === "from") inFromClause = true;
        } else if (clauseTerminators.has(lower)) {
          expectTable = false;
          inFromClause = false;
        } else {
          expectTable = false;
        }
        i = end;
        continue;
      }
      if (ch === "," && inFromClause) {
        expectTable = true;
      } else if (ch === ";") {
        expectTable = false;
        inFromClause = false;
      } else if (ch !== ".") {
        expectTable = false;
      }
      i += 1;
    }
    return false;
  }

  async function trashTable(
    db: NodeSqlite.DatabaseSync,
    input: TrashTableInput,
  ): Promise<TrashTableResult> {
    const requested = input.name.trim();
    if (
      !requested ||
      policy.isReserved(requested) ||
      policy.isInternal(requested) ||
      policy.nameKey(requested).startsWith("_base_")
    ) {
      throw fail("reserved_table", "Bottega manages that table.");
    }
    return policy.inTransaction(db, true, () => {
      const existing = db
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ? COLLATE NOCASE")
        .get(requested);
      if (!existing || typeof existing.name !== "string") {
        throw fail("invalid_request", `Table "${requested}" does not exist.`);
      }
      const exactName = existing.name;
      const targetKey = policy.nameKey(exactName);
      // Reject trashing when live tables, views, or triggers depend on this table, because
      // SQLite rewrites foreign keys and view definitions to point at the hidden trash name.
      const otherTables = db
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name != ?")
        .all(exactName);
      for (const row of otherTables) {
        const otherName = String(row.name);
        if (policy.nameKey(otherName).startsWith("_bottega_trash_")) continue;
        const foreignKeys = db
          .prepare(`PRAGMA foreign_key_list(${policy.quoteIdentifier(otherName)})`)
          .all();
        if (foreignKeys.some((fk) => policy.nameKey(String(fk.table)) === targetKey)) {
          throw fail(
            "invalid_request",
            `Cannot delete "${exactName}" while table "${otherName}" references it with a foreign key.`,
          );
        }
      }
      const dependentObjects = db
        .prepare(
          "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE type IN ('view', 'trigger')",
        )
        .all();
      for (const obj of dependentObjects) {
        const objType = String(obj.type);
        const objName = String(obj.name);
        const tblName = typeof obj.tbl_name === "string" ? obj.tbl_name : "";
        const objSql = typeof obj.sql === "string" ? obj.sql : "";
        if (
          policy.nameKey(tblName) === targetKey ||
          (objSql.length > 0 && sqlReferencesTable(objSql, exactName))
        ) {
          throw fail(
            "invalid_request",
            `Cannot delete "${exactName}" while ${objType} "${objName}" depends on it.`,
          );
        }
      }
      const trashId = newConnectionId();
      const trashedName = `_bottega_trash_${trashId.replaceAll("-", "")}`;
      const meta = db.prepare("SELECT * FROM _bottega_tables WHERE name = ?").get(exactName) as
        | {
            description?: string;
            group_label?: string | null;
            table_id?: string | null;
            created_by_thread?: string | null;
            created_by_app?: string | null;
            created_at?: string;
          }
        | undefined;
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO _bottega_trashed_tables
          (id, original_name, trashed_name, description, group_label, table_id, created_by_thread, created_by_app, created_at, was_pinned, trashed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        trashId,
        exactName,
        trashedName,
        meta?.description ?? "",
        meta?.group_label ?? null,
        meta?.table_id ?? null,
        meta?.created_by_thread ?? null,
        meta?.created_by_app ?? null,
        meta?.created_at ?? now,
        input.wasPinned ? 1 : 0,
        now,
      );
      db.prepare("DELETE FROM _bottega_tables WHERE name = ?").run(exactName);
      db.exec(
        `ALTER TABLE ${policy.quoteIdentifier(exactName)} RENAME TO ${policy.quoteIdentifier(trashedName)}`,
      );
      const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?");
      for (const metadata of ["_base_fields", "_base_views"]) {
        if (exists.get(metadata)) {
          db.prepare(
            `UPDATE ${policy.quoteIdentifier(metadata)} SET table_name = ? WHERE table_name = ? COLLATE NOCASE`,
          ).run(trashedName, exactName);
        }
      }
      return { trashId, name: exactName, wasPinned: input.wasPinned };
    });
  }

  async function restoreTable(
    db: NodeSqlite.DatabaseSync,
    input: RestoreTableInput,
  ): Promise<RestoreTableResult> {
    const trashId = input.trashId.trim();
    if (!trashId) throw fail("invalid_request", "Nothing to restore.");
    return policy.inTransaction(db, true, () => {
      const entry = db
        .prepare("SELECT * FROM _bottega_trashed_tables WHERE id = ?")
        .get(trashId) as
        | {
            original_name: string;
            trashed_name: string;
            description: string;
            group_label: string | null;
            table_id: string | null;
            created_by_thread: string | null;
            created_by_app: string | null;
            created_at: string;
            was_pinned: number;
          }
        | undefined;
      if (!entry) {
        throw fail("invalid_request", "Nothing to restore.");
      }
      const trashedExists = db
        .prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?")
        .get(entry.trashed_name);
      if (!trashedExists) {
        db.prepare("DELETE FROM _bottega_trashed_tables WHERE id = ?").run(trashId);
        throw fail("invalid_request", "Nothing to restore.");
      }
      const conflict = db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type IN ('table', 'view') AND name = ? COLLATE NOCASE",
        )
        .get(entry.original_name);
      if (conflict) {
        throw fail("invalid_request", `"${entry.original_name}" already exists.`);
      }
      db.exec(
        `ALTER TABLE ${policy.quoteIdentifier(entry.trashed_name)} RENAME TO ${policy.quoteIdentifier(entry.original_name)}`,
      );
      db.prepare(`
        INSERT OR REPLACE INTO _bottega_tables
          (name, description, group_label, table_id, created_by_thread, created_by_app, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        entry.original_name,
        entry.description,
        entry.group_label,
        entry.table_id ?? newConnectionId(),
        entry.created_by_thread,
        entry.created_by_app,
        entry.created_at,
      );
      const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?");
      for (const metadata of ["_base_fields", "_base_views"]) {
        if (exists.get(metadata)) {
          db.prepare(
            `UPDATE ${policy.quoteIdentifier(metadata)} SET table_name = ? WHERE table_name = ? COLLATE NOCASE`,
          ).run(entry.original_name, entry.trashed_name);
        }
      }
      db.prepare("DELETE FROM _bottega_trashed_tables WHERE id = ?").run(trashId);
      return { name: entry.original_name, wasPinned: entry.was_pinned === 1 };
    });
  }

  function listTables(db: NodeSqlite.DatabaseSync): ProjectDbTablesResult {
    const entries = db
      .prepare(`
      SELECT s.name, c.description, c.group_label, p.strict
      FROM sqlite_schema s LEFT JOIN _bottega_tables c ON c.name = s.name
      LEFT JOIN pragma_table_list p ON p.schema = 'main' AND p.name = s.name
      WHERE s.type = 'table' ORDER BY s.name COLLATE NOCASE, s.name
    `)
      .all();
    const readColumns = readTableColumns(db);
    return entries.flatMap(({ name, description, group_label, strict }) => {
      const table = String(name);
      if (policy.isReserved(table) || policy.isInternal(table)) return [];
      const { fields: tableColumns, rowIdAlias } = readColumns(table);
      return [
        {
          name: table,
          description: typeof description === "string" ? description : "",
          ...(typeof group_label === "string" ? { groupLabel: group_label } : {}),
          ...(strict === 1 ? { strict: true } : {}),
          columns: tableColumns.map((column) => ({
            name: String(column.name),
            type: String(column.type),
            notNull: column.notnull === 1,
            primaryKey: Number(column.pk) > 0,
            ...(column.name === rowIdAlias ? { rowIdAlias: true } : {}),
            ...(column.hidden === 2 || column.hidden === 3 ? { generated: true } : {}),
            ...(Number(column.pk) > 0 && typeof column.dflt_value === "string"
              ? { hasDefault: true }
              : {}),
          })),
          rowCount: Number(
            db.prepare(`SELECT count(*) AS count FROM ${policy.quoteIdentifier(table)}`).get()
              ?.count,
          ),
        },
      ];
    });
  }

  function emptyCopy(writer: NodeSqlite.DatabaseSync) {
    const triggers = writer
      .prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger'")
      .all();
    const tables = writer
      .prepare(
        "SELECT name FROM pragma_table_list WHERE schema = 'main' AND type IN ('table', 'virtual')",
      )
      .all();
    writer.exec("PRAGMA foreign_keys = OFF; BEGIN");
    try {
      for (const trigger of triggers)
        writer.exec(`DROP TRIGGER ${policy.quoteIdentifier(String(trigger.name))}`);
      for (const { name } of tables) {
        const table = String(name);
        if (!policy.isReserved(table) && !policy.isInternal(table)) {
          writer.exec(`DELETE FROM ${policy.quoteIdentifier(table)}`);
        }
      }
      for (const { sql } of triggers) writer.exec(String(sql));
      writer.exec("COMMIT");
    } catch (cause) {
      if (writer.isTransaction) writer.exec("ROLLBACK");
      throw cause;
    }
  }

  async function open(directory: string, check?: { readonly empty: boolean }) {
    const filename = path.join(directory, "data.db");
    const unavailable = () => fail("db_error", "The project database files could not be accessed.");
    const assertLocalFiles = () => {
      if (!files.statIfPresent(directory)?.isDirectory()) throw unavailable();
      for (const suffix of ["", "-wal", "-shm", "-journal"]) {
        const stat = files.statIfPresent(filename + suffix);
        if (stat !== undefined && !stat.isFile()) throw unavailable();
      }
    };
    assertLocalFiles();
    const connectionId = newConnectionId();
    const database =
      check === undefined ? filename : `file:${connectionId}?mode=memory&cache=shared`;
    const writer = new sqlite.DatabaseSync(database);
    let reader: NodeSqlite.DatabaseSync | undefined;
    try {
      const identity = files.statIfPresent(filename);
      const assertPresent = () => {
        if (check) return;
        assertLocalFiles();
        const current = files.statIfPresent(filename);
        if (
          identity === undefined ||
          current?.ino !== identity.ino ||
          current.dev !== identity.dev
        ) {
          throw fail(
            "db_error",
            "The project database moved or was replaced. Restore it before using it again.",
          );
        }
      };
      const run = <A>(operation: () => A) =>
        policy.retryBusy(() => {
          assertPresent();
          return operation();
        });
      const settings =
        "PRAGMA busy_timeout = 0; PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;";
      if (check && identity) {
        const source = new sqlite.DatabaseSync(filename, { readOnly: true });
        try {
          await sqlite.backup(source, database);
        } finally {
          source.close();
        }
        if (check.empty) emptyCopy(writer);
      }
      await run(() => writer.exec(settings + (check ? "" : " PRAGMA journal_mode = WAL;")));
      await run(() =>
        policy.inTransaction(writer, false, () => {
          writer.exec(initializeSchema);
          ensureTableIds(writer);
        }),
      );
      const readConnection = new sqlite.DatabaseSync(database, check ? {} : { readOnly: true });
      reader = readConnection;
      await run(() => readConnection.exec(settings));
      const dataVersion = writer.prepare("PRAGMA main.data_version");
      const schemaVersion = writer.prepare("PRAGMA main.schema_version");
      const written = new Map<string, number>();
      function tableVersion(table: string) {
        const name = policy.nameKey(table);
        // data_version changes for a commit through a different SQLite connection.
        return JSON.stringify([
          connectionId,
          name,
          written.get(name) ?? 0,
          dataVersion.get()?.data_version,
          schemaVersion.get()?.schema_version,
        ]);
      }
      function recordWrites(tables: ReadonlyArray<string>) {
        for (const table of tables) {
          const name = policy.nameKey(table);
          written.set(name, (written.get(name) ?? 0) + 1);
        }
      }
      return {
        directory,
        check: check !== undefined,
        writer,
        reader: readConnection,
        assertPresent,
        run,
        query: (input: QueryInput) =>
          run(() => {
            // Obtain the version first so a racing external commit can only invalidate the read.
            const version =
              input.withTableVersion === undefined
                ? undefined
                : tableVersion(input.withTableVersion);
            const result = query(readConnection, input);
            return version === undefined ? result : { ...result, tableVersion: version };
          }),
        exec: (input: ExecInput) =>
          run(async () => {
            const result = await exec(writer, input, tableVersion);
            recordWrites(result.tables);
            return result;
          }),
        recordWrites,
        tables: () => run(() => listTables(readConnection)),
        catalog: (afterMigration: number) => run(() => catalog(readConnection, afterMigration)),
        trashTable: (input: TrashTableInput) =>
          run(async () => {
            const result = await trashTable(writer, input);
            recordWrites([result.name]);
            return result;
          }),
        restoreTable: (input: RestoreTableInput) =>
          run(async () => {
            const result = await restoreTable(writer, input);
            recordWrites([result.name]);
            return result;
          }),
        close() {
          readConnection.close();
          writer.close();
        },
      };
    } catch (cause) {
      reader?.close();
      writer.close();
      throw cause;
    }
  }

  return { open };
}

export type Connection = Awaited<ReturnType<ReturnType<typeof makeConnection>["open"]>>;
