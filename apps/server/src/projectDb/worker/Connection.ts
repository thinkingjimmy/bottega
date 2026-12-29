/**
 * [INPUT]: node:sqlite, node:path, node:url pathToFileURL, SHA-256 hashing, the SQL policy, and the file and failure services of the subprocess.
 * [OUTPUT]: makeConnection serves versioned reads, cold read-only queries/tables, TEMP-trigger row identity, server-constructed updateRow, atomic updateAttachments, verified record references, guarded writes, consistent table catalogs, VACUUM INTO snapshots, and in-memory check copies.
 * [POS]: Owns the SQLite connections of one project. Runs inside the subprocess beside Migrator.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- Native SQLite opens the database and records timestamps in a subprocess without an Effect clock.
import type {
  inspectProjectTables,
  ProjectAppSchema,
  ProjectAppStorage,
} from "./ProjectAppTables.ts";
import type * as NodePath from "node:path";
import type * as NodeSqlite from "node:sqlite";
import type * as NodeURL from "node:url";
import type {
  BaseAttachmentItem,
  BaseRecordRef,
  ProjectDbApplyRetentionOptions,
  ProjectDbExecInput,
  ProjectDbExecResult,
  ProjectDbMetadataResult,
  ProjectDbPreviewRetentionResult,
  ProjectDbQueryInput,
  ProjectDbQueryResult,
  ProjectDbRetentionPolicy,
  ProjectDbStorageType,
  ProjectDbTableVisibilityOptions,
  ProjectDbTableVisibilityResult,
  ProjectDbTablesResult,
  ProjectDbTransactionOptions,
  ProjectDbTransactionResult,
  ProjectDbUpdateAttachmentsInput,
  ProjectDbUpdateAttachmentsResult,
  ProjectDbUpdateRowInput,
  ProjectDbUpdateRowResult,
  ProjectDbVerifyAttachmentTargetInput,
  ProjectDbVerifyAttachmentTargetResult,
  SqlValue,
} from "@t3tools/contracts/bottega";
import type { Failures, Files } from "./Host.ts";
import type { TableMove } from "./Migrator.ts";
import type {
  ApplyRetentionWorkerResult,
  EnforceRetentionWorkerResult,
  RetentionEngine,
} from "./RetentionEngine.ts";
import type { SqlPolicy } from "./SqlPolicy.ts";

import type { accessBase, SourceInput } from "./BaseSource.ts";
import type { projectRecords, recordPolicy, ProjectRecordScope } from "./ProjectRecords.ts";
import type { ProjectRecordsResult } from "@t3tools/contracts/bottega";
interface ConnectionParts {
  readonly accessBase: typeof accessBase;
  readonly recordPolicy: typeof recordPolicy;
  readonly projectRecords: typeof projectRecords;
  readonly inspectProjectTables: typeof inspectProjectTables;
  readonly path: typeof NodePath;
  readonly sqlite: typeof NodeSqlite;
  readonly pathToFileURL: typeof NodeURL.pathToFileURL;
  readonly policy: SqlPolicy;
  readonly retention: RetentionEngine;
  readonly files: Files;
  readonly failures: Failures;
  readonly newConnectionId: () => string;
  readonly sha256: (text: string) => string;
}

export type QueryInput = Omit<ProjectDbQueryInput, "projectId"> & {
  /** Server-side table-level read-only whitelist enforced in SQLITE_READ authorizer. */
  readonly allowedTables?: ReadonlyArray<string> | undefined;
  /** Set by the server when an uninitialized project has no rows yet. */
  readonly emptyIfMissing?: boolean;
};
export type ExecInput = Omit<ProjectDbExecInput, "projectId" | "source">;
export interface ExecResult extends ProjectDbExecResult {
  readonly tables: ReadonlyArray<string>;
}
export type TransactionInput = ProjectDbTransactionOptions;
export interface TransactionResult extends ProjectDbTransactionResult {
  readonly tables: ReadonlyArray<string>;
}
export type UpdateRowInput = Omit<ProjectDbUpdateRowInput, "projectId" | "source">;
export type UpdateRowResult = ProjectDbUpdateRowResult & {
  readonly tables: ReadonlyArray<string>;
};
export type UpdateAttachmentsInput = Omit<
  ProjectDbUpdateAttachmentsInput,
  "projectId" | "source"
> & {
  readonly verifiedFiles?: Readonly<
    Record<string, { readonly type: string; readonly size: number }>
  >;
};
export type UpdateAttachmentsResult = ProjectDbUpdateAttachmentsResult & {
  readonly tables: ReadonlyArray<string>;
};
export type VerifyAttachmentTargetInput = Omit<ProjectDbVerifyAttachmentTargetInput, "projectId">;
export type VerifyAttachmentTargetResult = ProjectDbVerifyAttachmentTargetResult;

export interface BaseCatalog {
  readonly migrationId: number;
  readonly tables: ReadonlyArray<{
    readonly name: string;
    readonly description: string;
    readonly tableId?: string;
    readonly createdAt?: string;
    readonly createdByThread?: string;
    readonly hidden?: boolean;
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

export interface VacuumSnapshotInput {
  readonly tempPath: string;
}

export interface VacuumSnapshotResult {
  readonly sizeBytes: number;
}

// Host.ts sends this function to the worker as source text. Use only its parameters and globals.
export function makeConnection({
  accessBase,
  projectRecords,
  recordPolicy,
  inspectProjectTables,
  path,
  sqlite,
  pathToFileURL,
  policy,
  retention,
  files,
  failures: { fail, codeOf },
  newConnectionId,
  sha256,
}: ConnectionParts) {
  const tableChanged = Symbol("tableChanged");
  const missingPrimaryKey = Symbol("missingPrimaryKey");
  const earlyOutcome = Symbol("earlyOutcome");
  const txRollback = Symbol("txRollback");
  const attachmentIdPattern = /^[0-9a-f]{64}\.[a-z0-9]{1,12}$/;
  const integerStringPattern = /^-?\d+$/;
  const minInt64 = -9223372036854775808n;
  const maxInt64 = 9223372036854775807n;
  const tombstoneRetentionMs = 7 * 24 * 60 * 60 * 1000;
  const quoteString = (value: string) => "'" + value.replaceAll("'", "''") + "'";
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

    CREATE TABLE IF NOT EXISTS _bottega_table_identity (
      table_id    TEXT PRIMARY KEY,
      table_epoch INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS _bottega_field_identity (
      table_id TEXT NOT NULL,
      column_name TEXT NOT NULL,
      generation INTEGER NOT NULL,
      PRIMARY KEY (table_id, column_name)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS _bottega_row_revisions (
      table_id TEXT NOT NULL,
      key_json TEXT NOT NULL,
      revision INTEGER NOT NULL,
      PRIMARY KEY (table_id, key_json)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS _bottega_attachment_ops (
      operation_id TEXT PRIMARY KEY,
      table_id     TEXT NOT NULL,
      column_name  TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      result_json  TEXT,
      applied_at   TEXT NOT NULL
    ) WITHOUT ROWID;

    CREATE INDEX IF NOT EXISTS idx_bottega_attachment_ops_compact
      ON _bottega_attachment_ops (applied_at)
      WHERE result_json IS NOT NULL;

    CREATE TABLE IF NOT EXISTS _bottega_base_identity (
      id INTEGER PRIMARY KEY CHECK(id=1), instance TEXT NOT NULL
    );
    INSERT OR IGNORE INTO _bottega_base_identity VALUES(1,lower(hex(randomblob(16))));
    CREATE TABLE IF NOT EXISTS _bottega_base_write_ops (
      operation_id TEXT PRIMARY KEY, digest TEXT NOT NULL, state TEXT NOT NULL, affected INTEGER NOT NULL, applied_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS _bottega_db_meta (
      id           INTEGER PRIMARY KEY CHECK (id = 1),
      data_version INTEGER NOT NULL DEFAULT 1,
      time_zone    TEXT NOT NULL DEFAULT 'UTC',
      updated_at   TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS _bottega_table_visibility (
      table_name TEXT PRIMARY KEY,
      hidden     INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS _bottega_retention_policies (
      id          INTEGER PRIMARY KEY CHECK (id = 1),
      policy_json TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );
  `;

  function checkQuotaInTx(
    db: NodeSqlite.DatabaseSync,
    maxBytes: number | null,
    allowDeleteOnly: boolean,
  ) {
    if (maxBytes === null || allowDeleteOnly) return;
    if (retention.readDatabaseSizeBytes(db) > maxBytes) {
      throw fail(
        "quota_exceeded",
        "This database reached its storage limit. Free space or remove old entries before adding more.",
      );
    }
  }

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
    db.exec(`
      INSERT OR IGNORE INTO _bottega_table_identity (table_id, table_epoch)
      SELECT table_id, 0 FROM _bottega_tables
      WHERE table_id IS NOT NULL AND table_id <> ''
    `);
  }

  function toTypedCell(value: NodeSqlite.SQLOutputValue): {
    readonly storage: ProjectDbStorageType;
    readonly value: typeof SqlValue.Type;
  } {
    if (value === null) return { storage: "null", value: null };
    if (typeof value === "bigint") return { storage: "integer", value: safeInteger(value) };
    if (typeof value === "number") {
      return { storage: "real", value: Number.isFinite(value) ? value : String(value) };
    }
    if (typeof value === "string") return { storage: "text", value };
    return { storage: "blob", value: Buffer.from(value).toString("base64") };
  }

  function bindTypedValue(
    storage: ProjectDbStorageType,
    value: typeof SqlValue.Type,
  ): NodeSqlite.SQLOutputValue {
    switch (storage) {
      case "null": {
        if (value !== null) {
          throw fail("invalid_request", "Expected null value for null storage type.");
        }
        return null;
      }
      case "integer": {
        if (typeof value === "boolean") return BigInt(Number(value));
        if (typeof value === "number") {
          if (!Number.isSafeInteger(value)) {
            throw fail(
              "invalid_request",
              "Integer values must be safe integers or decimal strings.",
            );
          }
          return BigInt(value);
        }
        if (typeof value === "string" && integerStringPattern.test(value)) {
          const parsed = BigInt(value);
          if (parsed < minInt64 || parsed > maxInt64) {
            throw fail("invalid_request", "Integer value is outside the signed 64-bit range.");
          }
          return parsed;
        }
        throw fail("invalid_request", "Invalid integer value.");
      }
      case "real": {
        if (typeof value === "number" && Number.isFinite(value)) return value;
        if (value === "Infinity") return Number.POSITIVE_INFINITY;
        if (value === "-Infinity") return Number.NEGATIVE_INFINITY;
        throw fail("invalid_request", "Real values must be finite numbers.");
      }
      case "text": {
        if (typeof value !== "string") {
          throw fail("invalid_request", "Text values must be strings.");
        }
        return value;
      }
      case "blob": {
        if (typeof value !== "string") {
          throw fail("invalid_request", "Blob values must be Base64 strings.");
        }
        const decoded = Buffer.from(value, "base64");
        if (decoded.toString("base64") !== value) {
          throw fail("invalid_request", "Blob values must be canonical Base64.");
        }
        return decoded;
      }
    }
  }

  function bindNextValue(
    storage: ProjectDbStorageType | undefined,
    value: typeof SqlValue.Type,
  ): NodeSqlite.SQLOutputValue {
    if (storage !== undefined) return bindTypedValue(storage, value);
    if (value === null) return null;
    if (typeof value === "boolean") return BigInt(Number(value));
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        throw fail("invalid_request", "Numeric values must be finite.");
      }
      return Number.isSafeInteger(value) && !Object.is(value, -0) ? BigInt(value) : value;
    }
    return value;
  }

  function encodeKeyJson(
    db: NodeSqlite.DatabaseSync,
    rawKeyValues: ReadonlyArray<NodeSqlite.SQLInputValue>,
  ): string {
    const columns = rawKeyValues.map((_, index) => `c${index}`).join(", ");
    const placeholders = rawKeyValues.map(() => "?").join(", ");
    const expressions = rawKeyValues
      .map(
        (_, index) =>
          `typeof(c${index}), CASE WHEN typeof(c${index}) = 'blob' THEN hex(c${index}) ELSE c${index} END`,
      )
      .join(", ");
    const row = db
      .prepare(
        `WITH k(${columns}) AS (SELECT ${placeholders}) SELECT json_array(${expressions}) AS key_json FROM k`,
      )
      .get(...rawKeyValues) as { key_json: string };
    return String(row.key_json);
  }

  function sqliteColumnAffinity(
    declaredType: string,
    strict: boolean,
  ): "INTEGER" | "TEXT" | "BLOB" | "REAL" | "NUMERIC" {
    const upper = declaredType.toUpperCase();
    if (strict && upper === "ANY") return "BLOB";
    if (upper.includes("INT")) return "INTEGER";
    if (upper.includes("CHAR") || upper.includes("CLOB") || upper.includes("TEXT")) return "TEXT";
    if (upper.length === 0 || upper.includes("BLOB")) return "BLOB";
    if (upper.includes("REAL") || upper.includes("FLOA") || upper.includes("DOUB")) return "REAL";
    return "NUMERIC";
  }

  function applySqliteAffinity(
    declaredType: string,
    strict: boolean,
    value: NodeSqlite.SQLOutputValue,
  ): NodeSqlite.SQLOutputValue {
    if (value === null || value instanceof Uint8Array) return value;
    const affinity = sqliteColumnAffinity(declaredType, strict);
    if (affinity === "BLOB") return value;
    const probe = new sqlite.DatabaseSync(":memory:");
    try {
      probe.exec(`CREATE TABLE p (v ${affinity})`);
      probe.prepare("INSERT INTO p (v) VALUES (?)").run(value);
      const stmt = probe.prepare("SELECT v FROM p");
      stmt.setReadBigInts(true);
      return (stmt.get() as { v: NodeSqlite.SQLOutputValue }).v;
    } finally {
      probe.close();
    }
  }

  function hasAmbiguousIdentitySyntax(syntax: string): boolean {
    if (/\b(?:union|intersect|except|join)\b/i.test(syntax)) return true;
    const tokenPattern =
      /\b(?:select|from|where|group|having|order|limit|window|values|set|with)\b|[(),]/gi;
    let depth = 0;
    const selectListDepths: number[] = [];
    const fromDepths: number[] = [];
    const popAtOrAbove = (stack: number[], minDepth: number) => {
      while (stack.length > 0 && stack.at(-1)! >= minDepth) stack.pop();
    };
    for (const match of syntax.matchAll(tokenPattern)) {
      const token = match[0]!.toLowerCase();
      const index = match.index!;
      if (token === "(") {
        const parentInFrom = fromDepths.at(-1) === depth;
        const opensSubquery = /^\s*(?:select|with)\b/i.test(syntax.slice(index + 1));
        depth += 1;
        // Parenthesized FROM clause such as `FROM (a, b)` keeps FROM scope active unless it opens a subquery.
        if (parentInFrom && !opensSubquery) {
          fromDepths.push(depth);
        }
      } else if (token === ")") {
        popAtOrAbove(selectListDepths, depth);
        popAtOrAbove(fromDepths, depth);
        depth = Math.max(0, depth - 1);
      } else if (token === "select" || token === "values") {
        // A subquery inside any SELECT projection list can attribute a PK column to another row.
        if (selectListDepths.length > 0) return true;
        if (token === "select") selectListDepths.push(depth);
      } else if (token === "from") {
        popAtOrAbove(selectListDepths, depth);
        if (fromDepths.at(-1) !== depth) fromDepths.push(depth);
      } else if (token === ",") {
        if (fromDepths.at(-1) === depth) return true;
      } else if (token === "window") {
        // WINDOW is a soft keyword usable as a table alias (`FROM t AS window, t b`);
        // treat it as a clause terminator only when it opens `WINDOW <name> AS (`.
        const before = syntax.slice(0, index);
        const after = syntax.slice(index + match[0]!.length);
        const isWindowClause =
          !/\bas\s*$/i.test(before) &&
          /^\s+(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*\s+)?as\s*\(/i.test(after);
        if (isWindowClause) {
          popAtOrAbove(selectListDepths, depth);
          popAtOrAbove(fromDepths, depth);
        }
      } else if (token !== "with") {
        popAtOrAbove(selectListDepths, depth);
        popAtOrAbove(fromDepths, depth);
      }
    }
    return false;
  }

  function resolveTableIdentity(
    db: NodeSqlite.DatabaseSync,
    by: "name" | "tableId",
    value: string,
  ) {
    const predicate = by === "name" ? "s.name = ? COLLATE NOCASE" : "c.table_id = ?";
    const row = db
      .prepare(`
        SELECT s.name, c.table_id, coalesce(i.table_epoch, 0) AS table_epoch, p.strict AS strict
        FROM main.sqlite_schema s
        JOIN _bottega_tables c ON c.name = s.name
        JOIN pragma_table_list p ON p.schema = 'main' AND p.name = s.name AND p.type = 'table'
        LEFT JOIN _bottega_table_identity i ON i.table_id = c.table_id
        WHERE s.type = 'table' AND ${predicate}
      `)
      .get(value) as
      | {
          name: string;
          table_id: string | null;
          table_epoch: number | bigint;
          strict: number | bigint;
        }
      | undefined;
    if (
      !row ||
      !row.table_id ||
      policy.isReserved(row.name) ||
      policy.isInternal(row.name) ||
      policy.nameKey(row.name).startsWith("_base_")
    ) {
      return undefined;
    }
    const { fields, key } = readTableColumns(db)(row.name);
    return {
      name: row.name,
      tableId: row.table_id,
      tableEpoch: Number(row.table_epoch),
      strict: Number(row.strict) === 1,
      fields,
      key,
    };
  }

  function typedKeyPredicate(
    entries: ReadonlyArray<{
      readonly column: string;
      readonly storage: ProjectDbStorageType;
      readonly bindValue: NodeSqlite.SQLInputValue;
    }>,
  ) {
    return {
      where: entries
        .map((entry) => {
          const quoted = policy.quoteIdentifier(entry.column);
          return `typeof(${quoted}) = ? AND ${quoted} COLLATE BINARY IS ?`;
        })
        .join(" AND "),
      params: entries.flatMap((entry) => [entry.storage, entry.bindValue]),
    };
  }

  function readKeyRevisionNumber(
    db: NodeSqlite.DatabaseSync,
    tableId: string,
    keyJson: string,
  ): number {
    const row = db
      .prepare("SELECT revision FROM _bottega_row_revisions WHERE table_id = ? AND key_json = ?")
      .get(tableId, keyJson) as { revision: number | bigint } | undefined;
    return Number(row?.revision ?? 0);
  }

  function readLiveRevision(
    db: NodeSqlite.DatabaseSync,
    tableId: string,
    tableEpoch: number,
    keyJson: string,
  ): string {
    return `${tableEpoch}:${readKeyRevisionNumber(db, tableId, keyJson)}`;
  }

  function compactAttachmentOps(db: NodeSqlite.DatabaseSync) {
    const compactCutoff = new Date(Date.now() - tombstoneRetentionMs).toISOString();
    db.prepare(
      "UPDATE _bottega_attachment_ops SET result_json = NULL WHERE result_json IS NOT NULL AND applied_at < ?",
    ).run(compactCutoff);
  }

  function armGuardWatch(
    db: NodeSqlite.DatabaseSync,
    tableId: string,
    originKeyJson: string,
    destKeyJson: string,
  ) {
    db.exec("DELETE FROM temp._bottega_guard_watch");
    const insert = db.prepare(
      "INSERT OR IGNORE INTO temp._bottega_guard_watch (table_id, key_json, expected_new, hit) VALUES (?, ?, ?, 0)",
    );
    insert.run(tableId, originKeyJson, destKeyJson);
    if (destKeyJson !== originKeyJson) {
      insert.run(tableId, destKeyJson, "");
    }
  }

  function consumeGuardWatchHits(db: NodeSqlite.DatabaseSync): number {
    const row = db
      .prepare("SELECT coalesce(sum(hit), 0) AS hits FROM temp._bottega_guard_watch")
      .get() as { hits: number | bigint };
    db.exec("DELETE FROM temp._bottega_guard_watch");
    return Number(row.hits);
  }

  function syncRevisionTriggers(writer: NodeSqlite.DatabaseSync) {
    const existing = writer
      .prepare(
        "SELECT name FROM temp.sqlite_schema WHERE type = 'trigger' AND name LIKE '_bottega_rev_%'",
      )
      .all() as Array<{ name: string }>;
    for (const row of existing) {
      writer.exec(`DROP TRIGGER IF EXISTS temp.${policy.quoteIdentifier(String(row.name))}`);
    }
    const tables = writer
      .prepare(`
        SELECT s.name, c.table_id
        FROM main.sqlite_schema s
        JOIN _bottega_tables c ON c.name = s.name
        JOIN pragma_table_list p ON p.schema = 'main' AND p.name = s.name AND p.type = 'table'
        WHERE s.type = 'table' AND c.table_id IS NOT NULL AND c.table_id <> ''
      `)
      .all() as Array<{ name: string; table_id: string }>;
    const readColumns = readTableColumns(writer);
    for (const { name, table_id } of tables) {
      const table = String(name);
      if (
        policy.isReserved(table) ||
        policy.isInternal(table) ||
        policy.nameKey(table).startsWith("_base_")
      ) {
        continue;
      }
      const { key } = readColumns(table);
      if (key.length === 0) continue;
      const pkNames = key.map((column) => String(column.name));
      const safeId = table_id.replace(/[^A-Za-z0-9_]/g, "_");
      const quotedTable = policy.quoteIdentifier(table);
      const literalId = quoteString(table_id);
      const keyExprFor = (prefix: "OLD" | "NEW") =>
        "json_array(" +
        pkNames
          .map((column) => {
            const ref = `${prefix}.${policy.quoteIdentifier(column)}`;
            return `typeof(${ref}), CASE WHEN typeof(${ref}) = 'blob' THEN hex(${ref}) ELSE ${ref} END`;
          })
          .join(", ") +
        ")";
      const newKeyExpr = keyExprFor("NEW");
      const oldKeyExpr = keyExprFor("OLD");
      const whenClause = pkNames
        .map((column) => {
          const quoted = policy.quoteIdentifier(column);
          return `typeof(OLD.${quoted}) <> typeof(NEW.${quoted}) OR OLD.${quoted} COLLATE BINARY IS NOT NEW.${quoted}`;
        })
        .join(" OR ");
      writer.exec(`
        CREATE TEMP TRIGGER ${policy.quoteIdentifier(`_bottega_rev_${safeId}_ins`)}
        AFTER INSERT ON main.${quotedTable}
        BEGIN
          INSERT INTO _bottega_row_revisions (table_id, key_json, revision)
          VALUES (${literalId}, ${newKeyExpr}, 1)
          ON CONFLICT (table_id, key_json) DO UPDATE SET revision = revision + 1;
        END;

        CREATE TEMP TRIGGER ${policy.quoteIdentifier(`_bottega_rev_${safeId}_upd`)}
        AFTER UPDATE ON main.${quotedTable}
        WHEN (${whenClause})
        BEGIN
          INSERT INTO _bottega_row_revisions (table_id, key_json, revision)
          VALUES (${literalId}, ${newKeyExpr}, 1)
          ON CONFLICT (table_id, key_json) DO UPDATE SET revision = revision + 1;
          UPDATE _bottega_guard_watch
          SET hit = hit + 1
          WHERE table_id = ${literalId} AND key_json = ${oldKeyExpr} AND expected_new <> ${newKeyExpr};
        END;

        CREATE TEMP TRIGGER ${policy.quoteIdentifier(`_bottega_rev_${safeId}_del`)}
        AFTER DELETE ON main.${quotedTable}
        BEGIN
          UPDATE _bottega_guard_watch
          SET hit = hit + 1
          WHERE table_id = ${literalId} AND key_json = ${oldKeyExpr};
        END;
      `);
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
      const hiddenRows = db
        .prepare("SELECT table_name FROM _bottega_table_visibility WHERE hidden = 1")
        .all();
      const hiddenKeys = new Set(
        hiddenRows.map(({ table_name }) => policy.nameKey(String(table_name))),
      );
      const tables = db
        .prepare(`
          SELECT s.name, coalesce(c.description, '') AS description, c.table_id AS tableId, c.created_at AS createdAt, c.created_by_thread AS createdByThread
          FROM sqlite_schema s LEFT JOIN _bottega_tables c ON c.name = s.name
          WHERE s.type = 'table' ORDER BY s.name COLLATE NOCASE, s.name
        `)
        .all()
        .flatMap(({ name, description, tableId, createdAt, createdByThread }) => {
          const table = String(name);
          const hidden = hiddenKeys.has(policy.nameKey(table));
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
                  ...(hidden ? { hidden: true } : {}),
                },
              ];
        });
      return { migrationId: Number(latest ?? 0), tables, moves };
    } finally {
      db.exec("ROLLBACK");
    }
  }

  function query(
    db: NodeSqlite.DatabaseSync,
    input: QueryInput,
    generation?: (id: string, epoch: number) => string,
  ): ProjectDbQueryResult {
    policy.readOwners(db);
    if ([input.withRecordIdentity, input.withTableVersion].some((t) => t && policy.hidden(t)))
      throw fail("reserved_table", "That table is unavailable to this App.");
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
    const wantsIdentity = input.withRecordIdentity !== undefined;
    const needsSnapshot = wantsIdentity || input.withRecord === true;
    const runQuery = (): ProjectDbQueryResult => {
      let origin:
        | {
            columns: NodeSqlite.StatementColumnMetadata[];
            row: Record<string, NodeSqlite.SQLOutputValue>;
          }
        | undefined;
      let stmtColumns: NodeSqlite.StatementColumnMetadata[] | undefined;
      const rawRows: Array<Record<string, NodeSqlite.SQLOutputValue>> = [];
      let direct = true;
      let source: string | null = null;
      const readOrigins = new Set<string>();
      const observeRead = (table: string | null, readOrigin: string | null) => {
        if (readOrigin) readOrigins.add(readOrigin);
        if (readOrigin || (source && source !== table)) direct = false;
        source = table;
      };
      const allowedTableSet =
        input.allowedTables !== undefined
          ? new Set(input.allowedTables.map((name) => policy.nameKey(name)))
          : undefined;
      const result = policy.withSqlPolicy(
        db,
        "query",
        () => {
          const stmt = db.prepare(sql);
          stmt.setReadBigInts(true);
          if (wantsIdentity) stmtColumns = stmt.columns();
          const rows: Array<Record<string, typeof SqlValue.Type>> = [];
          let remaining = offset;
          for (const row of stmt.iterate(...params)) {
            if (remaining > 0) {
              remaining--;
              continue;
            }
            if (rows.length === limit) return { rows, hasMore: true };
            if (input.withRecord && !offset && !rows.length) {
              origin = { columns: stmt.columns(), row };
            }
            if (wantsIdentity) rawRows.push(row);
            rows.push(
              Object.fromEntries(
                Object.entries(row).map(([name, value]) => [name, sqlValue(value)]),
              ),
            );
          }
          return { rows, hasMore: false };
        },
        {
          ...(input.withRecord || wantsIdentity ? { observeRead } : {}),
          ...(allowedTableSet ? { allowedTables: allowedTableSet } : {}),
        },
      ).value;

      const syntax = sql.replace(
        /'(?:[^']|'')*'|"(?:""|[^"])*"|`[^`]*`|\[[^\]]*\]|--[^\r\n]*|\/\*[\s\S]*?\*\//g,
        " ",
      );
      let readThroughView = false;
      if (wantsIdentity && readOrigins.size > 0) {
        const originNames = [...readOrigins];
        const placeholders = originNames.map(() => "?").join(", ");
        readThroughView =
          db
            .prepare(
              `SELECT 1 FROM main.sqlite_schema WHERE type = 'view' AND name COLLATE NOCASE IN (${placeholders}) LIMIT 1`,
            )
            .get(...originNames) !== undefined;
      }
      const isAmbiguousIdentityQuery = readThroughView || hasAmbiguousIdentitySyntax(syntax);

      let recordIdentity: ProjectDbQueryResult["recordIdentity"];
      if (wantsIdentity && stmtColumns !== undefined && !isAmbiguousIdentityQuery) {
        const target = resolveTableIdentity(db, "name", input.withRecordIdentity!);
        if (target && target.key.length > 0) {
          const outputNameCounts = new Map<string, number>();
          for (const col of stmtColumns) {
            outputNameCounts.set(col.name, (outputNameCounts.get(col.name) ?? 0) + 1);
          }
          const pkOutputNames: string[] = [];
          let mappedAll = true;
          for (const pkField of target.key) {
            const pkName = String(pkField.name);
            const match = stmtColumns.find(
              (col) =>
                col.database === "main" &&
                col.table !== null &&
                policy.nameKey(col.table) === policy.nameKey(target.name) &&
                col.column !== null &&
                policy.nameKey(col.column) === policy.nameKey(pkName),
            );
            if (!match || outputNameCounts.get(match.name) !== 1) {
              mappedAll = false;
              break;
            }
            pkOutputNames.push(match.name);
          }
          if (mappedAll) {
            const rowKeyJsons: string[] = [];
            let allNonNull = true;
            for (const rawRow of rawRows) {
              const rawKeyValues: NodeSqlite.SQLInputValue[] = [];
              for (const outName of pkOutputNames) {
                const value = rawRow[outName];
                if (value === null || value === undefined) {
                  allNonNull = false;
                  break;
                }
                rawKeyValues.push(value);
              }
              if (!allNonNull) break;
              rowKeyJsons.push(encodeKeyJson(db, rawKeyValues));
            }
            if (allNonNull) {
              const uniqueKeys = [...new Set(rowKeyJsons)];
              const revMap = new Map<string, number>();
              if (uniqueKeys.length > 0) {
                const placeholders = uniqueKeys.map(() => "?").join(", ");
                const revRows = db
                  .prepare(
                    `SELECT key_json, revision FROM _bottega_row_revisions WHERE table_id = ? AND key_json IN (${placeholders})`,
                  )
                  .all(target.tableId, ...uniqueKeys) as Array<{
                  key_json: string;
                  revision: number | bigint;
                }>;
                for (const revRow of revRows) {
                  revMap.set(String(revRow.key_json), Number(revRow.revision));
                }
              }
              const prefix = generation?.(target.tableId, target.tableEpoch);
              recordIdentity = {
                ...(prefix && rowKeyJsons.every((key) => prefix.length + 1 + key.length <= 4096)
                  ? {
                      records: rowKeyJsons.map((key) => ({
                        key: prefix + ":" + key,
                        revision: revMap.get(key) ?? 0,
                      })),
                    }
                  : {}),
                tableId: target.tableId,
                tableEpoch: target.tableEpoch,
                rowRevisions: rowKeyJsons.map(
                  (keyJson) => `${target.tableEpoch}:${revMap.get(keyJson) ?? 0}`,
                ),
              };
            }
          }
        }
      }

      let record: ProjectDbQueryResult["record"];
      if (direct && origin && !result.hasMore && result.rows.length === 1) {
        // Compound queries can report the first SELECT's column origins for another table's row.
        if (
          /^\s*SELECT\b/i.test(syntax) &&
          !/\b(?:union|intersect|except|join|group|having|distinct|over)\b/i.test(syntax) &&
          syntax.match(/\bselect\b/gi)?.length === 1 &&
          !/[,()]/.test(syntax.split(/\bfrom\b/i)[1]?.split(/\b(?:where|order|limit)\b/i)[0] ?? "")
        ) {
          record = recordFromResult(db, origin.columns, origin.row);
        }
      }

      return {
        ...result,
        ...(record ? { record } : {}),
        ...(recordIdentity ? { recordIdentity } : {}),
      };
    };

    if (!needsSnapshot) return runQuery();
    db.exec("BEGIN");
    try {
      return runQuery();
    } finally {
      if (db.isTransaction) db.exec("ROLLBACK");
    }
  }

  function recordFromResult(
    db: NodeSqlite.DatabaseSync,
    columns: NodeSqlite.StatementColumnMetadata[],
    row: Record<string, NodeSqlite.SQLOutputValue>,
  ): BaseRecordRef | undefined {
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
    const key: Array<BaseRecordRef["key"][number]> = [];
    const rawKeyValues: NodeSqlite.SQLInputValue[] = [];
    for (const field of fields) {
      const column = String(field.name);
      const source = columns.find((entry) => entry.column === column);
      const value = source && row[source.name];
      if (value == null) return;
      rawKeyValues.push(value);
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
    const identity = resolveTableIdentity(db, "name", table);
    if (identity) {
      const keyJson = encodeKeyJson(db, rawKeyValues);
      const recordRevision = readLiveRevision(db, identity.tableId, identity.tableEpoch, keyJson);
      return {
        table,
        key,
        tableId: identity.tableId,
        recordRevision,
      };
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
      const key = fields
        .filter((column) => Number(column.pk) > 0)
        .sort((a, b) => Number(a.pk) - Number(b.pk));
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
    onLockAcquired: () => number,
    onCommitted: (schemaVersion: number) => void,
    maxBytes: number | null = null,
  ): Promise<ExecResult> {
    const statement = policy.singleStatement(input.sql);
    const params = policy.bindings(input.params);
    const { guard } = input;
    if (guard) policy.assertWritable(guard.table);
    try {
      const result = await policy.inTransaction(db, true, () => {
        const txSchemaVersion = onLockAcquired();
        if (guard?.kind === "delete" && guard.version !== tableVersion(guard.table)) {
          throw tableChanged;
        }
        const inserted =
          guard && guard.kind !== "delete"
            ? insertedKeyCheck(db, guard.table, guard.kind)
            : undefined;
        const capture = input.withRecord && !guard ? recordWrite(db, statement, params) : undefined;
        let isDeleteOnly = false;
        const write = policy.withSqlPolicy(db, "exec", (directWrite) => {
          const stmt = db.prepare(capture ?? statement + (inserted?.returning ?? ""));
          const target = directWrite();
          if (!target) {
            throw fail("sql_not_allowed", "Use INSERT, UPDATE, or DELETE to write data.");
          }
          isDeleteOnly = target.action === sqlite.constants.SQLITE_DELETE;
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
        if (Number(stats.changes) > 0) {
          checkQuotaInTx(db, maxBytes, isDeleteOnly);
          retention.bumpDataVersion(db, new Date().toISOString());
        }
        const origin = write.value.origin;
        const record =
          origin && Number(stats.changes) === 1
            ? recordFromResult(db, origin.columns, origin.row)
            : undefined;
        return { stats, tables: write.tables, record, txSchemaVersion };
      });
      onCommitted(result.txSchemaVersion);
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

  async function runTransaction(
    db: NodeSqlite.DatabaseSync,
    input: TransactionInput,
    onLockAcquired: () => number,
    onCommitted: (schemaVersion: number) => void,
    maxBytes: number | null = null,
  ): Promise<TransactionResult> {
    if (!Array.isArray(input.steps) || input.steps.length === 0 || input.steps.length > 64) {
      throw fail("invalid_request", "Provide between 1 and 64 steps for db.transaction.");
    }
    const txReadOnly = input.readOnly === true;
    const compiled = input.steps.map((step) => ({
      sql: policy.singleStatement(step.sql),
      params: policy.bindings(step.params),
      readOnly: txReadOnly || step.readOnly === true,
      onZeroChanges: step.onZeroChanges ?? "continue",
    }));

    let rollbackOutcome: TransactionResult | undefined;
    try {
      const outcome = await policy.inTransaction(db, !txReadOnly, () => {
        const txSchemaVersion = txReadOnly ? -1 : onLockAcquired();
        const beforeVersion = retention.readDataVersion(db);
        const results: Array<{
          rows: Array<Record<string, typeof SqlValue.Type>>;
          changes: number;
          lastInsertRowid?: number | string;
        }> = [];
        const touchedTables = new Set<string>();
        let stoppedAt: number | null = null;
        let totalChanges = 0;
        let hadNonDeleteWrite = false;

        for (let i = 0; i < compiled.length; i++) {
          const step = compiled[i]!;
          if (step.readOnly) {
            const readRes = policy.withSqlPolicy(db, "query", () => {
              const stmt = db.prepare(step.sql);
              stmt.setReadBigInts(true);
              const rows: Array<Record<string, typeof SqlValue.Type>> = [];
              for (const row of stmt.iterate(...step.params)) {
                if (rows.length >= 500) break;
                rows.push(
                  Object.fromEntries(
                    Object.entries(row).map(([name, value]) => [name, sqlValue(value)]),
                  ),
                );
              }
              return rows;
            });
            results.push({ rows: readRes.value, changes: 0 });
            continue;
          }

          let stepAction: number | undefined;
          const writeRes = policy.withSqlPolicy(db, "exec", (directWrite) => {
            const stmt = db.prepare(step.sql);
            const target = directWrite();
            if (!target) {
              throw fail("sql_not_allowed", "Use INSERT, UPDATE, or DELETE for write steps.");
            }
            stepAction = target.action;
            stmt.setReadBigInts(true);
            return stmt.run(...step.params);
          });
          const changes = Number(writeRes.value.changes);
          const lastInsertRowid = safeInteger(writeRes.value.lastInsertRowid);
          results.push({ rows: [], changes, lastInsertRowid });
          if (changes > 0) {
            totalChanges += changes;
            if (stepAction !== sqlite.constants.SQLITE_DELETE) {
              hadNonDeleteWrite = true;
            }
            for (const t of writeRes.tables) touchedTables.add(t);
          } else if (step.onZeroChanges === "stop") {
            stoppedAt = i;
            break;
          } else if (step.onZeroChanges === "rollback") {
            rollbackOutcome = {
              results,
              stoppedAt: i,
              dataVersion: beforeVersion,
              tables: [],
            };
            throw txRollback;
          }
        }

        let finalVersion = beforeVersion;
        if (totalChanges > 0) {
          checkQuotaInTx(db, maxBytes, !hadNonDeleteWrite);
          finalVersion = retention.bumpDataVersion(db, new Date().toISOString());
        }
        return {
          txSchemaVersion,
          result: {
            results,
            stoppedAt,
            dataVersion: finalVersion,
            tables: [...touchedTables].sort(),
          },
        };
      });
      if (!txReadOnly) onCommitted(outcome.txSchemaVersion);
      return outcome.result;
    } catch (cause) {
      if (cause === txRollback && rollbackOutcome !== undefined) {
        return rollbackOutcome;
      }
      throw cause;
    }
  }

  function readBaseFieldKinds(db: NodeSqlite.DatabaseSync, tableName: string): Map<string, string> {
    const kinds = new Map<string, string>();
    const hasFields = db
      .prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = '_base_fields'")
      .get();
    if (!hasFields) return kinds;
    const rows = db
      .prepare("SELECT column_name, kind FROM _base_fields WHERE table_name = ? COLLATE NOCASE")
      .all(tableName) as Array<{ column_name: string; kind: string }>;
    for (const row of rows) {
      kinds.set(policy.nameKey(String(row.column_name)), String(row.kind));
    }
    return kinds;
  }

  function validateTypedKey(
    pkFields: ReadonlyArray<Record<string, NodeSqlite.SQLOutputValue>>,
    inputKey: BaseRecordRef["key"],
  ) {
    if (pkFields.length === 0) {
      throw fail("invalid_request", "Choose an ordinary table with a primary key.");
    }
    if (inputKey.length !== pkFields.length) {
      throw fail("invalid_request", "The key must match every primary key column of the table.");
    }
    const inputByKey = new Map<string, BaseRecordRef["key"][number]>();
    for (const entry of inputKey) {
      const normalized = policy.nameKey(entry.column);
      if (inputByKey.has(normalized)) {
        throw fail("invalid_request", "Duplicate primary key column in key.");
      }
      inputByKey.set(normalized, entry);
    }
    return pkFields.map((field) => {
      const column = String(field.name);
      const match = inputByKey.get(policy.nameKey(column));
      if (!match) {
        throw fail("invalid_request", `Missing primary key column "${column}".`);
      }
      const bindValue = bindTypedValue(match.storage, match.value);
      return {
        column,
        storage: match.storage,
        value: match.value,
        bindValue,
      };
    });
  }

  function parseAttachmentCellStrict(raw: NodeSqlite.SQLOutputValue): BaseAttachmentItem[] {
    if (raw === null || raw === "") return [];
    if (typeof raw !== "string") {
      throw fail(
        "invalid_request",
        "The attachment cell contains non-text data and cannot be updated safely.",
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw fail(
        "invalid_request",
        "The attachment cell contains malformed JSON and cannot be updated safely.",
      );
    }
    if (!Array.isArray(parsed)) {
      throw fail("invalid_request", "The attachment cell must be a JSON array.");
    }
    const items: BaseAttachmentItem[] = [];
    for (const entry of parsed) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        throw fail(
          "invalid_request",
          "The attachment cell contains a malformed item and cannot be updated safely.",
        );
      }
      const candidate = entry as Record<string, unknown>;
      if (
        typeof candidate.id !== "string" ||
        !attachmentIdPattern.test(candidate.id) ||
        typeof candidate.name !== "string" ||
        typeof candidate.type !== "string" ||
        typeof candidate.size !== "number" ||
        !Number.isSafeInteger(candidate.size) ||
        candidate.size < 0
      ) {
        throw fail(
          "invalid_request",
          "The attachment cell contains an invalid attachment entry and cannot be updated safely.",
        );
      }
      const normalizedName = candidate.name.trim().slice(0, 255) || candidate.id;
      const normalizedType = candidate.type.trim().slice(0, 255) || "application/octet-stream";
      items.push({
        id: candidate.id,
        name: normalizedName,
        type: normalizedType,
        size: candidate.size,
      });
    }
    return items;
  }

  function mergeAttachmentDelta(
    current: ReadonlyArray<BaseAttachmentItem>,
    delta: {
      readonly add?: ReadonlyArray<BaseAttachmentItem> | undefined;
      readonly remove?: ReadonlyArray<string> | undefined;
      readonly position?: "append" | "prepend" | undefined;
    },
  ): BaseAttachmentItem[] {
    const removeSet = new Set(delta.remove ?? []);
    const kept = current.filter((item) => !removeSet.has(item.id));
    const seen = new Set(kept.map((item) => item.id));
    const additions: BaseAttachmentItem[] = [];
    for (const item of delta.add ?? []) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      additions.push({
        id: item.id,
        name: item.name,
        type: item.type,
        size: item.size,
      });
    }
    return (delta.position ?? "append") === "prepend"
      ? [...additions, ...kept]
      : [...kept, ...additions];
  }

  async function updateRow(
    db: NodeSqlite.DatabaseSync,
    input: UpdateRowInput,
    onLockAcquired: () => number,
    onCommitted: (schemaVersion: number) => void,
    maxBytes: number | null = null,
  ): Promise<UpdateRowResult> {
    policy.assertWritable(input.table);
    if (input.columns.length === 0) {
      throw fail("invalid_request", "Specify at least one column to update.");
    }
    const earlyResult = (result: ProjectDbUpdateRowResult) => ({ [earlyOutcome]: result });
    try {
      const outcome = await policy.inTransaction(db, true, () => {
        const txSchemaVersion = onLockAcquired();
        const target = resolveTableIdentity(db, "tableId", input.tableId);
        if (!target || policy.nameKey(target.name) !== policy.nameKey(input.table)) {
          throw fail("invalid_request", "The table name does not match tableId.");
        }
        const canonicalKey = validateTypedKey(target.key, input.key);
        const fieldsByKey = new Map(
          target.fields.map((field) => [policy.nameKey(String(field.name)), field]),
        );
        const seenColumns = new Set<string>();
        const parsedColumns = input.columns.map((columnInput) => {
          const normalized = policy.nameKey(columnInput.column);
          if (seenColumns.has(normalized)) {
            throw fail("invalid_request", `Duplicate column "${columnInput.column}" in updateRow.`);
          }
          seenColumns.add(normalized);
          const field = fieldsByKey.get(normalized);
          if (!field) {
            throw fail(
              "invalid_request",
              `Column "${columnInput.column}" does not exist on "${target.name}".`,
            );
          }
          if (field.hidden === 2 || field.hidden === 3) {
            throw fail(
              "invalid_request",
              `Generated column "${String(field.name)}" cannot be updated.`,
            );
          }
          const expectedBind = bindTypedValue(
            columnInput.expected.storage,
            columnInput.expected.value,
          );
          const nextBind = bindNextValue(columnInput.next.storage, columnInput.next.value);
          return {
            canonicalName: String(field.name),
            declaredType: String(field.type),
            expectedStorage: columnInput.expected.storage,
            expectedBind,
            nextValue: columnInput.next.value,
            nextStorage: columnInput.next.storage,
            nextBind,
            kind: columnInput.kind ?? "non_attachment",
          };
        });

        const quotedTable = `main.${policy.quoteIdentifier(target.name)}`;
        const { where: pkWhere, params: pkParams } = typedKeyPredicate(canonicalKey);

        const existsStmt = db.prepare(
          `SELECT 1 AS ok FROM ${quotedTable} WHERE ${pkWhere} LIMIT 1`,
        );
        existsStmt.setReadBigInts(true);
        if (existsStmt.get(...pkParams) === undefined) {
          throw earlyResult({ status: "row_not_found" });
        }

        const keyJson = encodeKeyJson(
          db,
          canonicalKey.map((entry) => entry.bindValue),
        );
        const preOriginRevNum = readKeyRevisionNumber(db, target.tableId, keyJson);
        const liveRevision = `${target.tableEpoch}:${preOriginRevNum}`;
        if (liveRevision !== input.recordRevision) {
          throw earlyResult({ status: "row_identity_changed" });
        }

        const fieldKinds = readBaseFieldKinds(db, target.name);
        for (const column of parsedColumns) {
          const liveIsAttachment =
            fieldKinds.get(policy.nameKey(column.canonicalName)) === "attachment";
          if (
            (column.kind === "attachment" && !liveIsAttachment) ||
            (column.kind === "non_attachment" && liveIsAttachment)
          ) {
            throw earlyResult({ status: "field_type_changed" });
          }
        }

        const updatedByKey = new Map(
          parsedColumns.map((column) => [policy.nameKey(column.canonicalName), column]),
        );
        const pkTouched = canonicalKey.some((entry) =>
          updatedByKey.has(policy.nameKey(entry.column)),
        );
        const expectedDestKeyJson = pkTouched
          ? encodeKeyJson(
              db,
              canonicalKey.map((entry) => {
                const updated = updatedByKey.get(policy.nameKey(entry.column));
                return updated === undefined
                  ? entry.bindValue
                  : applySqliteAffinity(updated.declaredType, target.strict, updated.nextBind);
              }),
            )
          : keyJson;
        const preDestRevNum =
          expectedDestKeyJson === keyJson
            ? preOriginRevNum
            : readKeyRevisionNumber(db, target.tableId, expectedDestKeyJson);

        const setClause = parsedColumns
          .map((column) => `${policy.quoteIdentifier(column.canonicalName)} = ?`)
          .join(", ");
        const setParams = parsedColumns.map((column) => column.nextBind);

        const expectedClauses: string[] = [];
        const expectedParams: NodeSqlite.SQLInputValue[] = [];
        for (const column of parsedColumns) {
          const quoted = policy.quoteIdentifier(column.canonicalName);
          if (column.expectedStorage === "null") {
            expectedClauses.push(`typeof(${quoted}) = 'null' AND ${quoted} IS NULL`);
          } else {
            expectedClauses.push(`typeof(${quoted}) = ? AND ${quoted} COLLATE BINARY IS ?`);
            expectedParams.push(column.expectedStorage, column.expectedBind);
          }
        }

        const pkNames = canonicalKey.map((entry) => entry.column);
        const returningClause = pkNames.map(policy.quoteIdentifier).join(", ");
        const updateSql = `UPDATE OR ABORT ${quotedTable} SET ${setClause} WHERE ${pkWhere} AND ${expectedClauses.join(" AND ")} RETURNING ${returningClause}`;
        const updateParams = [...setParams, ...pkParams, ...expectedParams];

        armGuardWatch(db, target.tableId, keyJson, expectedDestKeyJson);
        const write = policy.withSqlPolicy(db, "exec", () => {
          const stmt = db.prepare(updateSql);
          stmt.setReadBigInts(true);
          const returnedRows = stmt.all(...updateParams);
          return { returnedRows, stats: statementStats(db) };
        });
        const watchHits = consumeGuardWatchHits(db);

        const changes = Number(write.value.stats.changes);
        if (watchHits > 0) throw earlyResult({ status: "trigger_conflict" });
        if (changes === 0) throw earlyResult({ status: "conflict" });
        if (changes > 1) {
          throw fail("invalid_request", "Single-row update matched more than one row.");
        }
        const returned = write.value.returnedRows[0];
        if (write.value.returnedRows.length !== 1 || returned === undefined) {
          throw earlyResult({ status: "trigger_conflict" });
        }

        const postPkRawValues: NodeSqlite.SQLInputValue[] = [];
        const postPkEntries: Array<{
          readonly column: string;
          readonly storage: ProjectDbStorageType;
          readonly bindValue: NodeSqlite.SQLInputValue;
        }> = [];
        for (const pkName of pkNames) {
          const rawValue = returned[pkName];
          if (rawValue === null || rawValue === undefined) {
            throw earlyResult({ status: "trigger_conflict" });
          }
          const cell = toTypedCell(rawValue);
          if (cell.storage === "null") throw earlyResult({ status: "trigger_conflict" });
          postPkRawValues.push(rawValue);
          postPkEntries.push({ column: pkName, storage: cell.storage, bindValue: rawValue });
        }
        const { where: postPkWhere, params: postPkParams } = typedKeyPredicate(postPkEntries);

        const selectCols = [...new Set([...pkNames, ...parsedColumns.map((c) => c.canonicalName)])];
        const postSelect = db.prepare(
          `SELECT ${selectCols.map(policy.quoteIdentifier).join(", ")} FROM ${quotedTable} WHERE ${postPkWhere} LIMIT 1`,
        );
        postSelect.setReadBigInts(true);
        const postRow = postSelect.get(...postPkParams);
        if (postRow === undefined) {
          throw earlyResult({ status: "trigger_conflict" });
        }

        const postFieldKinds = readBaseFieldKinds(db, target.name);
        for (const column of parsedColumns) {
          const postIsAttachment =
            postFieldKinds.get(policy.nameKey(column.canonicalName)) === "attachment";
          if (
            (column.kind === "attachment" && !postIsAttachment) ||
            (column.kind === "non_attachment" && postIsAttachment)
          ) {
            throw earlyResult({ status: "trigger_conflict" });
          }
        }

        for (const column of parsedColumns) {
          if (column.kind !== "attachment") continue;
          const actual = postRow[column.canonicalName];
          if (column.nextValue === null) {
            if (actual !== null) throw earlyResult({ status: "trigger_conflict" });
          } else if (typeof column.nextValue === "string") {
            if (typeof actual !== "string" || actual !== column.nextValue) {
              throw earlyResult({ status: "trigger_conflict" });
            }
          } else {
            const actualCell = toTypedCell(actual ?? null);
            const expectedNext = toTypedCell(column.nextBind);
            if (
              actualCell.storage !== expectedNext.storage ||
              actualCell.value !== expectedNext.value
            ) {
              throw earlyResult({ status: "trigger_conflict" });
            }
          }
        }

        const postKey: Array<BaseRecordRef["key"][number]> = [];
        for (const pkName of pkNames) {
          const cell = toTypedCell(postRow[pkName] ?? null);
          if (cell.storage === "null" || cell.value === null || typeof cell.value === "boolean") {
            throw earlyResult({ status: "trigger_conflict" });
          }
          postKey.push({ column: pkName, storage: cell.storage, value: cell.value });
        }
        const postKeyJson = encodeKeyJson(db, postPkRawValues);
        const postRevNum = readKeyRevisionNumber(db, target.tableId, postKeyJson);
        if (postKeyJson === keyJson) {
          if (postRevNum !== preOriginRevNum) {
            throw earlyResult({ status: "trigger_conflict" });
          }
        } else if (
          !pkTouched ||
          postKeyJson !== expectedDestKeyJson ||
          postRevNum !== preDestRevNum + 1 ||
          readKeyRevisionNumber(db, target.tableId, keyJson) !== preOriginRevNum
        ) {
          throw earlyResult({ status: "trigger_conflict" });
        }
        const postRevision = `${target.tableEpoch}:${postRevNum}`;
        const cells = Object.fromEntries(
          parsedColumns.map((column) => [
            column.canonicalName,
            toTypedCell(postRow[column.canonicalName] ?? null),
          ]),
        );
        const record: BaseRecordRef = {
          table: target.name,
          key: postKey,
          tableId: target.tableId,
          recordRevision: postRevision,
        };
        checkQuotaInTx(db, maxBytes, false);
        retention.bumpDataVersion(db, new Date().toISOString());
        return {
          result: {
            status: "updated" as const,
            record,
            committed: {
              key: postKey,
              recordRevision: postRevision,
              cells,
            },
            tables: [...write.tables].sort(),
          },
          txSchemaVersion,
        };
      });
      onCommitted(outcome.txSchemaVersion);
      return outcome.result;
    } catch (cause) {
      if (typeof cause === "object" && cause !== null && earlyOutcome in cause) {
        return {
          ...(cause as { [earlyOutcome]: ProjectDbUpdateRowResult })[earlyOutcome],
          tables: [],
        };
      }
      throw cause;
    }
  }

  async function updateAttachments(
    db: NodeSqlite.DatabaseSync,
    input: UpdateAttachmentsInput,
    onLockAcquired: () => number,
    onCommitted: (schemaVersion: number) => void,
    maxBytes: number | null = null,
  ): Promise<UpdateAttachmentsResult> {
    policy.assertWritable(input.table);
    const operationId = input.operationId.trim();
    if (!operationId) {
      throw fail("invalid_request", "Provide a non-empty operationId.");
    }
    const add = input.add ?? [];
    const remove = input.remove ?? [];
    if (add.length === 0 && remove.length === 0) {
      throw fail("invalid_request", "Provide at least one attachment to add or remove.");
    }
    for (const item of add) {
      const trimmedName = item.name.trim();
      const trimmedType = item.type.trim();
      if (
        !attachmentIdPattern.test(item.id) ||
        !trimmedName ||
        trimmedName.length > 255 ||
        !trimmedType ||
        trimmedType.length > 255 ||
        !Number.isSafeInteger(item.size) ||
        item.size < 0
      ) {
        throw fail(
          "invalid_request",
          "Each added attachment must include valid id, name, type, and size.",
        );
      }
    }
    for (const id of remove) {
      if (!attachmentIdPattern.test(id)) {
        throw fail("invalid_request", "Each removed attachment id must be a valid AppFileId.");
      }
    }
    if (input.key.length === 0) {
      throw fail("invalid_request", "The key must include at least one primary key column.");
    }
    const normalizedInputKey: Array<{
      readonly columnKey: string;
      readonly bindValue: NodeSqlite.SQLOutputValue;
    }> = [];
    const seenKeyCols = new Set<string>();
    for (const entry of input.key) {
      const columnKey = policy.nameKey(entry.column);
      if (seenKeyCols.has(columnKey)) {
        throw fail("invalid_request", "Duplicate primary key column in key.");
      }
      seenKeyCols.add(columnKey);
      normalizedInputKey.push({
        columnKey,
        bindValue: bindTypedValue(entry.storage, entry.value),
      });
    }
    normalizedInputKey.sort((left, right) =>
      left.columnKey < right.columnKey ? -1 : left.columnKey > right.columnKey ? 1 : 0,
    );
    const position = input.position ?? "append";
    const earlyResult = (result: ProjectDbUpdateAttachmentsResult) => ({ [earlyOutcome]: result });

    try {
      const outcome = await policy.inTransaction(db, true, () => {
        const txSchemaVersion = onLockAcquired();
        const requestHash = sha256(
          JSON.stringify({
            tableId: input.tableId,
            key: normalizedInputKey.map((entry) => [
              entry.columnKey,
              encodeKeyJson(db, [entry.bindValue]),
            ]),
            recordRevision: input.recordRevision,
            column: policy.nameKey(input.column),
            position,
            add: add.map((item) => ({
              id: item.id,
              name: item.name,
              type: item.type,
              size: item.size,
            })),
            remove: [...remove],
          }),
        );

        const existingOp = db
          .prepare(
            "SELECT request_hash, result_json, applied_at FROM _bottega_attachment_ops WHERE operation_id = ?",
          )
          .get(operationId) as
          | { request_hash: string; result_json: string | null; applied_at: string }
          | undefined;
        if (existingOp !== undefined) {
          if (existingOp.request_hash !== requestHash) {
            throw fail(
              "conflict",
              `operationId "${operationId}" was already used for a different attachment update.`,
            );
          }
          const compactCutoff = new Date(Date.now() - tombstoneRetentionMs).toISOString();
          const expired = String(existingOp.applied_at) < compactCutoff;
          const attachmentsAtApply =
            expired || existingOp.result_json === null
              ? undefined
              : parseAttachmentCellStrict(existingOp.result_json);
          throw earlyResult({
            status: "replayed",
            appliedAt: String(existingOp.applied_at),
            ...(attachmentsAtApply === undefined ? {} : { attachmentsAtApply }),
          });
        }

        const target = resolveTableIdentity(db, "tableId", input.tableId);
        if (!target || policy.nameKey(target.name) !== policy.nameKey(input.table)) {
          throw fail("invalid_request", "The table name does not match tableId.");
        }
        const field = target.fields.find(
          (entry) => policy.nameKey(String(entry.name)) === policy.nameKey(input.column),
        );
        if (!field) {
          throw fail(
            "invalid_request",
            `Column "${input.column}" does not exist on "${target.name}".`,
          );
        }
        if (field.hidden === 2 || field.hidden === 3) {
          throw fail(
            "invalid_request",
            `Generated column "${String(field.name)}" cannot be updated.`,
          );
        }
        if (Number(field.pk) > 0) {
          throw fail(
            "invalid_request",
            `Primary key column "${String(field.name)}" cannot be updated as an attachment field.`,
          );
        }
        const canonicalColumn = String(field.name);
        const fieldKinds = readBaseFieldKinds(db, target.name);
        if (fieldKinds.get(policy.nameKey(canonicalColumn)) !== "attachment") {
          throw fail(
            "field_type_changed",
            `Column "${canonicalColumn}" is not configured as an attachment field.`,
          );
        }

        const canonicalKey = validateTypedKey(target.key, input.key);
        const keyJson = encodeKeyJson(
          db,
          canonicalKey.map((entry) => entry.bindValue),
        );

        const quotedTable = `main.${policy.quoteIdentifier(target.name)}`;
        const quotedColumn = policy.quoteIdentifier(canonicalColumn);
        const { where: pkWhere, params: pkParams } = typedKeyPredicate(canonicalKey);

        const readStmt = db.prepare(
          `SELECT ${quotedColumn} AS cell FROM ${quotedTable} WHERE ${pkWhere} LIMIT 1`,
        );
        readStmt.setReadBigInts(true);
        const currentRow = readStmt.get(...pkParams) as
          | { cell: NodeSqlite.SQLOutputValue }
          | undefined;
        if (currentRow === undefined) {
          throw fail("row_not_found", "The target record no longer exists.");
        }

        const liveRevision = readLiveRevision(db, target.tableId, target.tableEpoch, keyJson);
        if (liveRevision !== input.recordRevision) {
          throw fail(
            "row_identity_uncertain",
            "The target record identity changed since it was read.",
          );
        }

        const verifiedAdd: BaseAttachmentItem[] = add.map((item) => {
          const verified =
            input.verifiedFiles !== undefined && Object.hasOwn(input.verifiedFiles, item.id)
              ? input.verifiedFiles[item.id]
              : undefined;
          if (!verified) {
            throw fail(
              "invalid_request",
              `Attachment "${item.id}" was not found in project storage.`,
            );
          }
          return {
            id: item.id,
            name: item.name.trim(),
            type: verified.type,
            size: verified.size,
          };
        });

        const currentItems = parseAttachmentCellStrict(currentRow.cell ?? null);
        const merged = mergeAttachmentDelta(currentItems, {
          add: verifiedAdd,
          remove,
          position,
        });
        const nextJson = JSON.stringify(merged);

        armGuardWatch(db, target.tableId, keyJson, keyJson);
        const write = policy.withSqlPolicy(db, "exec", () => {
          const stmt = db.prepare(
            `UPDATE OR ABORT ${quotedTable} SET ${quotedColumn} = ? WHERE ${pkWhere}`,
          );
          return stmt.run(nextJson, ...pkParams);
        });
        const watchHits = consumeGuardWatchHits(db);
        if (watchHits > 0) {
          throw fail(
            "conflict",
            "A database trigger modified, replaced, or retyped the target record during attachment update.",
          );
        }
        const changes = Number(write.value.changes);
        if (changes === 0) {
          throw fail("row_not_found", "The target record no longer exists.");
        }
        if (changes > 1) {
          throw fail("invalid_request", "Attachment update matched more than one row.");
        }

        const verifyStmt = db.prepare(
          `SELECT ${quotedColumn} AS cell FROM ${quotedTable} WHERE ${pkWhere} LIMIT 1`,
        );
        verifyStmt.setReadBigInts(true);
        const verified = verifyStmt.get(...pkParams) as
          | { cell: NodeSqlite.SQLOutputValue }
          | undefined;
        const postFieldKinds = readBaseFieldKinds(db, target.name);
        const postRevision = readLiveRevision(db, target.tableId, target.tableEpoch, keyJson);
        if (
          verified === undefined ||
          typeof verified.cell !== "string" ||
          verified.cell !== nextJson ||
          postFieldKinds.get(policy.nameKey(canonicalColumn)) !== "attachment" ||
          postRevision !== liveRevision
        ) {
          throw fail(
            "conflict",
            "A database trigger modified, replaced, or retyped the target record during attachment update.",
          );
        }

        const appliedAt = new Date().toISOString();
        db.prepare(`
          INSERT INTO _bottega_attachment_ops
            (operation_id, table_id, column_name, request_hash, result_json, applied_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(operationId, target.tableId, canonicalColumn, requestHash, nextJson, appliedAt);

        compactAttachmentOps(db);

        const record: BaseRecordRef = {
          table: target.name,
          tableId: target.tableId,
          recordRevision: postRevision,
          key: canonicalKey.map((entry) => ({
            column: entry.column,
            storage: entry.storage,
            value: entry.value,
          })),
        };
        checkQuotaInTx(db, maxBytes, false);
        retention.bumpDataVersion(db, appliedAt);
        return {
          result: {
            status: "updated" as const,
            appliedAt,
            attachments: merged,
            record,
            tables: [...write.tables].sort(),
          },
          txSchemaVersion,
        };
      });
      onCommitted(outcome.txSchemaVersion);
      return outcome.result;
    } catch (cause) {
      if (typeof cause === "object" && cause !== null && earlyOutcome in cause) {
        return {
          ...(cause as { [earlyOutcome]: ProjectDbUpdateAttachmentsResult })[earlyOutcome],
          tables: [],
        };
      }
      throw cause;
    }
  }

  function verifyAttachmentTarget(
    db: NodeSqlite.DatabaseSync,
    input: VerifyAttachmentTargetInput,
  ): VerifyAttachmentTargetResult {
    policy.readOwners(db);
    policy.assertWritable(input.table);
    if (input.key.length === 0) {
      return {
        ok: false,
        code: "invalid_request",
        message: "The key must include at least one primary key column.",
      };
    }
    db.exec("BEGIN");
    try {
      const target = resolveTableIdentity(db, "tableId", input.tableId);
      if (!target || policy.nameKey(target.name) !== policy.nameKey(input.table)) {
        return {
          ok: false,
          code: "invalid_request",
          message: "The table name does not match tableId.",
        };
      }
      const field = target.fields.find(
        (entry) => policy.nameKey(String(entry.name)) === policy.nameKey(input.column),
      );
      if (!field) {
        return {
          ok: false,
          code: "invalid_request",
          message: `Column "${input.column}" does not exist on "${target.name}".`,
        };
      }
      if (field.hidden === 2 || field.hidden === 3) {
        return {
          ok: false,
          code: "invalid_request",
          message: `Generated column "${String(field.name)}" cannot be updated.`,
        };
      }
      if (Number(field.pk) > 0) {
        return {
          ok: false,
          code: "invalid_request",
          message: `Primary key column "${String(field.name)}" cannot be updated as an attachment field.`,
        };
      }
      const canonicalColumn = String(field.name);
      const fieldKinds = readBaseFieldKinds(db, target.name);
      if (fieldKinds.get(policy.nameKey(canonicalColumn)) !== "attachment") {
        return {
          ok: false,
          code: "field_type_changed",
          message: `Column "${canonicalColumn}" is not configured as an attachment field.`,
        };
      }

      let canonicalKey: ReturnType<typeof validateTypedKey>;
      try {
        canonicalKey = validateTypedKey(target.key, input.key);
      } catch (cause) {
        if (codeOf(cause) === "invalid_request" && cause instanceof Error) {
          return { ok: false, code: "invalid_request", message: cause.message };
        }
        throw cause;
      }

      const keyJson = encodeKeyJson(
        db,
        canonicalKey.map((entry) => entry.bindValue),
      );
      const quotedTable = `main.${policy.quoteIdentifier(target.name)}`;
      const quotedColumn = policy.quoteIdentifier(canonicalColumn);
      const { where: pkWhere, params: pkParams } = typedKeyPredicate(canonicalKey);

      const readStmt = db.prepare(
        `SELECT ${quotedColumn} AS cell FROM ${quotedTable} WHERE ${pkWhere} LIMIT 1`,
      );
      readStmt.setReadBigInts(true);
      const currentRow = readStmt.get(...pkParams) as
        | { cell: NodeSqlite.SQLOutputValue }
        | undefined;
      if (currentRow === undefined) {
        return {
          ok: false,
          code: "row_not_found",
          message: "The target record no longer exists.",
        };
      }

      const liveRevision = readLiveRevision(db, target.tableId, target.tableEpoch, keyJson);
      if (liveRevision !== input.recordRevision) {
        return {
          ok: false,
          code: "row_identity_uncertain",
          message: "The target record identity changed since it was read.",
        };
      }

      try {
        parseAttachmentCellStrict(currentRow.cell ?? null);
      } catch (cause) {
        if (codeOf(cause) === "invalid_request" && cause instanceof Error) {
          return { ok: false, code: "invalid_request", message: cause.message };
        }
        throw cause;
      }

      return {
        ok: true,
        column: canonicalColumn,
        record: {
          table: target.name,
          tableId: target.tableId,
          recordRevision: liveRevision,
          key: canonicalKey.map((entry) => ({
            column: entry.column,
            storage: entry.storage,
            value: entry.value,
          })),
        },
      };
    } finally {
      db.exec("ROLLBACK");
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
      policy.ownedName(requested) ||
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
      retention.bumpDataVersion(db, now);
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
            owner_source?: string | null;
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
      if (
        entry.owner_source != null ||
        policy.ownedName(entry.original_name) ||
        policy.ownedName(entry.trashed_name)
      ) {
        throw fail("reserved_table", "Bottega manages that table.");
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
      retention.bumpDataVersion(db, new Date().toISOString());
      return { name: entry.original_name, wasPinned: entry.was_pinned === 1 };
    });
  }

  function listTables(db: NodeSqlite.DatabaseSync): ProjectDbTablesResult {
    policy.readOwners(db);
    const hasVisibility =
      db
        .prepare(
          "SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = '_bottega_table_visibility'",
        )
        .get() !== undefined;
    const hiddenSet = new Set<string>();
    if (hasVisibility) {
      const hiddenRows = db
        .prepare("SELECT table_name FROM _bottega_table_visibility WHERE hidden = 1")
        .all() as Array<{ table_name: string }>;
      for (const row of hiddenRows) hiddenSet.add(policy.nameKey(String(row.table_name)));
    }
    const entries = db
      .prepare(`
      SELECT s.name, c.description, c.group_label, c.table_id, p.strict
      FROM sqlite_schema s LEFT JOIN _bottega_tables c ON c.name = s.name
      LEFT JOIN pragma_table_list p ON p.schema = 'main' AND p.name = s.name
      WHERE s.type = 'table' ORDER BY s.name COLLATE NOCASE, s.name
    `)
      .all();
    const readColumns = readTableColumns(db);
    return entries.flatMap(({ name, description, group_label, table_id, strict }) => {
      const table = String(name);
      if (policy.hidden(table) || policy.isReserved(table) || policy.isInternal(table)) return [];
      const { fields: tableColumns, rowIdAlias } = readColumns(table);
      const isHidden = hiddenSet.has(policy.nameKey(table));
      return [
        {
          name: table,
          ...(typeof table_id === "string" && table_id ? { tableId: table_id } : {}),
          description: typeof description === "string" ? description : "",
          ...(typeof group_label === "string" ? { groupLabel: group_label } : {}),
          ...(strict === 1 ? { strict: true } : {}),
          ...(isHidden ? { hidden: true } : {}),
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

  async function runVacuumInto(
    db: NodeSqlite.DatabaseSync,
    tempPath: string,
    verifySource?: () => void,
  ): Promise<VacuumSnapshotResult> {
    if (!tempPath || tempPath.includes("\0") || !path.isAbsolute(tempPath)) {
      throw fail("invalid_request", "Snapshot temporary path must be an absolute path.");
    }
    if (!files.statDirectoryIfPresent(path.dirname(tempPath))?.isDirectory()) {
      throw fail("invalid_request", "Snapshot destination directory does not exist.");
    }
    if (files.statIfPresent(tempPath) !== undefined) {
      throw fail("invalid_request", "Snapshot temporary path already exists.");
    }
    const cleanupTemp = () => {
      files.removeIfPresent(tempPath);
      files.removeIfPresent(`${tempPath}-journal`);
      files.removeIfPresent(`${tempPath}-wal`);
      files.removeIfPresent(`${tempPath}-shm`);
    };
    try {
      await policy.retryBusy(() => {
        verifySource?.();
        cleanupTemp();
        db.prepare("VACUUM INTO ?").run(tempPath);
      });
      const stat = files.statIfPresent(tempPath);
      if (!stat?.isFile()) {
        throw fail("db_error", "Could not verify the database snapshot.");
      }
      return { sizeBytes: stat.size };
    } catch (cause) {
      cleanupTemp();
      throw cause;
    }
  }

  function openReadOnlyDatabase(
    directory: string,
    options?: {
      readonly immutableWhenClean?: boolean;
      readonly isolateSidecarReads?: boolean;
      readonly isolate?: boolean;
    },
  ): { readonly db: NodeSqlite.DatabaseSync; readonly close: () => void } | null {
    const filename = path.join(directory, "data.db");
    const unavailable = () => fail("db_error", "The project database files could not be accessed.");
    const folder = files.statIfPresent(directory);
    if (!folder) return null;
    if (!folder.isDirectory()) throw unavailable();
    const dbStat = files.statIfPresent(filename);
    if (dbStat === undefined) {
      return null;
    }
    if (!dbStat.isFile()) throw unavailable();
    let hasSidecar = false;
    for (const suffix of ["-wal", "-shm", "-journal"]) {
      const stat = files.statIfPresent(filename + suffix);
      if (stat !== undefined) {
        if (!stat.isFile()) throw unavailable();
        if (suffix === "-wal" || suffix === "-journal") hasSidecar = true;
      }
    }
    // When a WAL/journal exists on a cold fenced database, copy into a private temp dir so SQLite
    // never creates `-shm` or modifies sidecar files inside the fenced workspace directory.
    if (options?.isolate || (hasSidecar && options?.isolateSidecarReads === true)) {
      if (!files.copyDatabaseForReadOnly) throw unavailable();
      const isolated = files.copyDatabaseForReadOnly(directory);
      try {
        const db = new sqlite.DatabaseSync(isolated.filename, { readOnly: true });
        return {
          db,
          close() {
            try {
              db.close();
            } finally {
              isolated.cleanup();
            }
          },
        };
      } catch (cause) {
        isolated.cleanup();
        throw cause;
      }
    }
    // When no WAL/journal sidecar exists on a fenced project, `immutable=1` prevents SQLite from creating `-wal`/`-shm` sidecars on read.
    const target =
      options?.immutableWhenClean === true && !hasSidecar
        ? `${pathToFileURL(filename).href}?mode=ro&immutable=1`
        : filename;
    const db = new sqlite.DatabaseSync(target, { readOnly: true });
    return {
      db,
      close() {
        db.close();
      },
    };
  }

  async function queryReadOnly(
    directory: string,
    input: QueryInput,
  ): Promise<ProjectDbQueryResult> {
    const opened = openReadOnlyDatabase(directory, { isolate: true });
    if (opened === null) {
      if (input.emptyIfMissing) return { rows: [], hasMore: false };
      throw fail("invalid_request", "The project database does not exist.");
    }
    const source = opened.db;
    try {
      await policy.retryBusy(() => {
        source.exec(
          "PRAGMA busy_timeout = 0; PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;",
        );
      });
      return await policy.retryBusy(() => {
        const version =
          input.withTableVersion === undefined
            ? undefined
            : JSON.stringify([
                newConnectionId(),
                policy.nameKey(input.withTableVersion),
                0,
                source.prepare("PRAGMA main.data_version").get()?.data_version,
                source.prepare("PRAGMA main.schema_version").get()?.schema_version,
              ]);
        const result = query(source, input);
        return version === undefined ? result : { ...result, tableVersion: version };
      });
    } finally {
      opened.close();
    }
  }

  async function tablesReadOnly(directory: string): Promise<ProjectDbTablesResult> {
    const opened = openReadOnlyDatabase(directory, { isolate: true });
    if (opened === null) {
      return [];
    }
    const source = opened.db;
    try {
      await policy.retryBusy(() => {
        source.exec("PRAGMA busy_timeout = 0; PRAGMA trusted_schema = OFF;");
      });
      return await policy.retryBusy(() => {
        const hasCatalog =
          source
            .prepare(
              "SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = '_bottega_tables'",
            )
            .get() !== undefined;
        if (!hasCatalog) return [];
        return listTables(source);
      });
    } finally {
      opened.close();
    }
  }

  function records(db: NodeSqlite.DatabaseSync, scope: ProjectRecordScope) {
    return projectRecords(
      db,
      scope,
      recordPolicy(scope),
      policy,
      fail,
      inspectProjectTables,
      newConnectionId,
      sha256,
      retention,
    );
  }
  async function appRecordsReadOnly(
    directory: string,
    scope: ProjectRecordScope,
  ): Promise<ProjectRecordsResult> {
    if (scope.request.operation !== "get" && scope.request.operation !== "page")
      throw fail("reserved_table", "Read only.");
    const opened = openReadOnlyDatabase(directory, { isolate: true });
    if (!opened) return { storage: "memory", records: [] };
    try {
      opened.db.exec("PRAGMA trusted_schema=OFF");
      return await policy.retryBusy(() => records(opened.db, scope));
    } finally {
      opened.close();
    }
  }

  async function appStorageReadOnly(
    directory: string,
    schema: ProjectAppSchema,
  ): Promise<ProjectAppStorage> {
    const opened = openReadOnlyDatabase(directory, { isolate: true });
    if (!opened) return "memory";
    try {
      opened.db.exec("PRAGMA trusted_schema=OFF");
      return await policy.retryBusy(() => inspectProjectTables(opened.db, schema, policy.nameKey));
    } finally {
      opened.close();
    }
  }

  async function metadataReadOnly(directory: string): Promise<ProjectDbMetadataResult> {
    const opened = openReadOnlyDatabase(directory, { isolate: true });
    if (!opened)
      return {
        dataVersion: 0,
        timeZone: "UTC",
        hiddenTables: [],
        retentionPolicy: null,
        sizeBytes: 0,
        quotaBytes: null,
      };
    try {
      opened.db.exec("PRAGMA trusted_schema=OFF");
      return await policy.retryBusy(() => retention.readMetadata(opened.db, null));
    } finally {
      opened.close();
    }
  }

  async function transactionReadOnly(
    directory: string,
    input: TransactionInput,
  ): Promise<TransactionResult> {
    if (input.readOnly !== true)
      throw fail("invalid_request", "A read-only transaction is required.");
    const opened = openReadOnlyDatabase(directory, { isolate: true });
    if (!opened)
      return {
        results: input.steps.map(() => ({ rows: [], changes: 0 })),
        tables: [],
        stoppedAt: null,
        dataVersion: 0,
      };
    try {
      opened.db.exec("PRAGMA trusted_schema=OFF");
      return await runTransaction(
        opened.db,
        input,
        () => -1,
        () => {},
      );
    } finally {
      opened.close();
    }
  }

  async function vacuumSnapshotReadOnly(
    directory: string,
    tempPath: string,
  ): Promise<VacuumSnapshotResult> {
    const opened = openReadOnlyDatabase(directory, { immutableWhenClean: true });
    if (opened === null) {
      throw fail("invalid_request", "The project database does not exist.");
    }
    const source = opened.db;
    try {
      await policy.retryBusy(() => {
        source.exec("PRAGMA busy_timeout = 0; PRAGMA trusted_schema = OFF;");
      });
      return await runVacuumInto(source, tempPath);
    } finally {
      opened.close();
    }
  }

  async function verifyAttachmentTargetReadOnly(
    directory: string,
    input: VerifyAttachmentTargetInput,
  ): Promise<VerifyAttachmentTargetResult> {
    const opened = openReadOnlyDatabase(directory, {
      immutableWhenClean: true,
      isolateSidecarReads: true,
    });
    if (opened === null) {
      return {
        ok: false,
        code: "row_not_found",
        message: "The project database does not exist.",
      };
    }
    const source = opened.db;
    try {
      await policy.retryBusy(() => {
        source.exec("PRAGMA busy_timeout = 0; PRAGMA trusted_schema = OFF;");
      });
      return await policy.retryBusy(() => {
        const meta = source
          .prepare(
            "SELECT count(*) AS count FROM main.sqlite_schema WHERE type = 'table' AND name IN ('_bottega_tables', '_bottega_table_identity', '_bottega_row_revisions')",
          )
          .get() as { count?: number } | undefined;
        if (Number(meta?.count ?? 0) < 3) {
          return {
            ok: false,
            code: "row_not_found",
            message: "The target record no longer exists.",
          } satisfies VerifyAttachmentTargetResult;
        }
        return verifyAttachmentTarget(source, input);
      });
    } finally {
      opened.close();
    }
  }

  async function open(
    directory: string,
    check?: { readonly empty: boolean },
    options?: {
      readonly timeZone?: string | undefined;
      readonly maxBytes?: number | undefined;
      readonly baseGeneration?: string | undefined;
    },
  ) {
    const quotaBytes =
      typeof options?.maxBytes === "number" &&
      Number.isSafeInteger(options.maxBytes) &&
      options.maxBytes > 0
        ? options.maxBytes
        : null;
    const initialTimeZone =
      typeof options?.timeZone === "string" && retention.isValidTimeZone(options.timeZone)
        ? options.timeZone
        : "UTC";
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
      const run = <A>(operation: () => A | Promise<A>): Promise<A> =>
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
      await run(() =>
        writer.exec(
          settings +
            (check ? "" : " PRAGMA journal_mode = WAL;") +
            ` CREATE TEMP TABLE IF NOT EXISTS _bottega_guard_watch (
                table_id     TEXT NOT NULL,
                key_json     TEXT NOT NULL,
                expected_new TEXT NOT NULL,
                hit          INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (table_id, key_json)
              ) WITHOUT ROWID;`,
        ),
      );
      await run(() =>
        policy.inTransaction(writer, false, () => {
          writer.exec(initializeSchema);
          writer
            .prepare(
              "INSERT OR IGNORE INTO _bottega_db_meta (id, data_version, time_zone, updated_at) VALUES (1, 1, ?, ?)",
            )
            .run(initialTimeZone, new Date().toISOString());
          ensureTableIds(writer);
          if (check) policy.ensureBaseFieldsLabel(writer);
          compactAttachmentOps(writer);
          writer
            .prepare("DELETE FROM _bottega_base_write_ops WHERE applied_at < ?")
            .run(Date.now() - tombstoneRetentionMs);
        }),
      );
      const readConnection = new sqlite.DatabaseSync(database, check ? {} : { readOnly: true });
      reader = readConnection;
      await run(() => readConnection.exec(settings));
      const dataVersion = writer.prepare("PRAGMA main.data_version");
      const schemaVersion = writer.prepare("PRAGMA main.schema_version");
      let externalVersion = dataVersion.get()?.data_version;
      let externalToken = options?.baseGeneration ?? "";
      let syncedSchemaVersion = -1;
      function ensureRevisionTriggersSyncedInTx() {
        const current = Number(schemaVersion.get()?.schema_version ?? -1);
        if (current !== syncedSchemaVersion) syncRevisionTriggers(writer);
        return current;
      }
      function markRevisionTriggersSynced(version: number) {
        syncedSchemaVersion = version;
      }
      function resetRevisionTriggerSync() {
        syncedSchemaVersion = -1;
      }
      // The project editor and the permission service must refer to the same row generation.
      function baseIdentity() {
        const current = dataVersion.get()?.data_version;
        if (externalVersion !== current) {
          externalVersion = current;
          externalToken = newConnectionId();
          resetRevisionTriggerSync();
        }
        const file = JSON.stringify([directory, identity?.dev, identity?.ino]);
        const instance = sha256(
          JSON.stringify([
            file,
            writer.prepare("SELECT instance FROM _bottega_base_identity").get()?.instance,
          ]),
        );
        return {
          instance,
          generation: (id: string, epoch: number, zone?: string) =>
            sha256(
              JSON.stringify([instance, externalToken, id, epoch, zone ? ["x-v1", zone] : null]),
            ),
        };
      }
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
        ensureRevisionTriggersSynced: () => {
          ensureRevisionTriggersSyncedInTx();
        },
        resetRevisionTriggerSync,
        beforeMigrationCommit: () => {
          if (check === undefined) {
            checkQuotaInTx(writer, quotaBytes, false);
            retention.bumpDataVersion(writer, new Date().toISOString());
          }
        },
        baseGeneration: () => {
          assertPresent();
          return externalVersion === dataVersion.get()?.data_version ? externalToken : null;
        },
        accessBase: (input: SourceInput) =>
          run(async () => {
            const writing = input.action === "commit" || input.action === "cancel";
            const result = await policy.inTransaction(writer, writing, () => {
              const generation = baseIdentity();
              if (input.action === "commit") {
                if (!input.batch || Date.now() >= input.batch.expires)
                  throw fail("invalid_request", "The write preview expired.");
                ensureRevisionTriggersSyncedInTx();
              }
              const meta = retention.readMetadata(writer, quotaBytes);
              const out = accessBase(input, {
                db: writer,
                policy,
                ...generation,
                hash: sha256,
                fail,
                version: tableVersion,
                timeZone: meta.timeZone,
                retention: meta.retentionPolicy,
              });
              if (out.changed) retention.bumpDataVersion(writer, new Date().toISOString());
              if (writing) checkQuotaInTx(writer, quotaBytes, false);
              assertPresent();
              return out;
            });
            if (result.changed) recordWrites([result.changed]);
            return result;
          }),
        appRecords: (scope: ProjectRecordScope) =>
          run(async () => {
            const writing =
              scope.request.operation === "put" || scope.request.operation === "delete";
            if (!writing)
              return policy.inTransaction(readConnection, false, () =>
                records(readConnection, scope),
              );
            const result = await policy.inTransaction(writer, true, () => {
              const saved = records(writer, scope);
              checkQuotaInTx(writer, quotaBytes, false);
              return saved;
            });
            resetRevisionTriggerSync();
            if (result.committed) recordWrites(result.committed.tables);
            return result;
          }),
        appStorage: (schema: ProjectAppSchema) =>
          run(() =>
            policy.inTransaction(readConnection, false, () =>
              inspectProjectTables(readConnection, schema, policy.nameKey),
            ),
          ),
        query: (input: QueryInput) =>
          run(() => {
            // Obtain the version first so a racing external commit can only invalidate the read.
            const version =
              input.withTableVersion === undefined
                ? undefined
                : tableVersion(input.withTableVersion);
            const result = query(
              readConnection,
              input,
              input.withBaseRecords && input.withRecordIdentity
                ? baseIdentity().generation
                : undefined,
            );
            return version === undefined ? result : { ...result, tableVersion: version };
          }),
        exec: (input: ExecInput) =>
          run(async () => {
            const result = await exec(
              writer,
              input,
              tableVersion,
              ensureRevisionTriggersSyncedInTx,
              markRevisionTriggersSynced,
              quotaBytes,
            );
            recordWrites(result.tables);
            return result;
          }),
        transaction: (input: TransactionInput) =>
          run(async () => {
            const result = await runTransaction(
              input.readOnly ? readConnection : writer,
              input,
              ensureRevisionTriggersSyncedInTx,
              markRevisionTriggersSynced,
              quotaBytes,
            );
            recordWrites(result.tables);
            return result;
          }),
        setTableVisibility: (
          input: ProjectDbTableVisibilityOptions,
        ): Promise<ProjectDbTableVisibilityResult> =>
          run(() =>
            retention.setTableVisibility(
              writer,
              input,
              Date.now(),
              ensureRevisionTriggersSyncedInTx,
              markRevisionTriggersSynced,
            ),
          ),
        getMetadata: (): Promise<ProjectDbMetadataResult> =>
          run(() => retention.readMetadata(readConnection, quotaBytes)),
        previewRetentionPolicy: (input: {
          readonly policy: ProjectDbRetentionPolicy;
          readonly nowMs?: number | undefined;
        }): Promise<ProjectDbPreviewRetentionResult> =>
          run(() =>
            retention.previewRetention(readConnection, input.policy, input.nowMs ?? Date.now()),
          ),
        applyRetentionPolicy: (input: {
          readonly options: ProjectDbApplyRetentionOptions;
          readonly nowMs?: number | undefined;
        }): Promise<ApplyRetentionWorkerResult> =>
          run(async () => {
            const result = await retention.applyRetention(
              writer,
              input.options,
              input.nowMs ?? Date.now(),
              ensureRevisionTriggersSyncedInTx,
              markRevisionTriggersSynced,
            );
            if (result.tables.length > 0) recordWrites(result.tables);
            return result;
          }),
        enforceDueRetention: (nowMs?: number): Promise<EnforceRetentionWorkerResult> =>
          run(async () => {
            const result = await retention.enforceDueRetention(
              writer,
              nowMs ?? Date.now(),
              ensureRevisionTriggersSyncedInTx,
              markRevisionTriggersSynced,
            );
            if (result.tables.length > 0) recordWrites(result.tables);
            return result;
          }),
        updateRow: (input: UpdateRowInput) =>
          run(async () => {
            const result = await updateRow(
              writer,
              input,
              ensureRevisionTriggersSyncedInTx,
              markRevisionTriggersSynced,
              quotaBytes,
            );
            if (result.status === "updated" && result.tables.length > 0) {
              recordWrites(result.tables);
            }
            return result;
          }),
        updateAttachments: (input: UpdateAttachmentsInput) =>
          run(async () => {
            const result = await updateAttachments(
              writer,
              input,
              ensureRevisionTriggersSyncedInTx,
              markRevisionTriggersSynced,
              quotaBytes,
            );
            if (result.status === "updated" && result.tables.length > 0) {
              recordWrites(result.tables);
            }
            return result;
          }),
        verifyAttachmentTarget: (input: VerifyAttachmentTargetInput) =>
          run(() => verifyAttachmentTarget(readConnection, input)),
        recordWrites,
        tables: () => run(() => listTables(readConnection)),
        catalog: (afterMigration: number) => run(() => catalog(readConnection, afterMigration)),
        trashTable: (input: TrashTableInput) =>
          run(async () => {
            const result = await trashTable(writer, input);
            resetRevisionTriggerSync();
            recordWrites([result.name]);
            return result;
          }),
        restoreTable: (input: RestoreTableInput) =>
          run(async () => {
            const result = await restoreTable(writer, input);
            resetRevisionTriggerSync();
            recordWrites([result.name]);
            return result;
          }),
        vacuumSnapshot: (input: VacuumSnapshotInput) =>
          runVacuumInto(readConnection, input.tempPath, assertPresent),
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

  return {
    open,
    queryReadOnly,
    tablesReadOnly,
    appRecordsReadOnly,
    appStorageReadOnly,
    metadataReadOnly,
    transactionReadOnly,
    vacuumSnapshotReadOnly,
    verifyAttachmentTargetReadOnly,
  };
}

export type Connection = Awaited<ReturnType<ReturnType<typeof makeConnection>["open"]>>;
