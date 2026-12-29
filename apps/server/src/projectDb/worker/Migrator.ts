/**
 * [INPUT]: Project SQLite connections, numbered SQL files, migration SQL, purposes, and source-specific schema rules.
 * [OUTPUT]: makeMigrator commits schema changes with backups, reconciles Base view fields and widths, and reports new tables.
 * [POS]: Reconciles migration files and applies each schema change under a single SQLite write lock. Runs inside the subprocess.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- File staging and native SQLite transactions share one synchronous filesystem boundary in a process without an Effect clock.
import type * as NodeCrypto from "node:crypto";
import type * as NodeFS from "node:fs";
import type * as NodePath from "node:path";
import type * as NodeSqlite from "node:sqlite";
import type { ProjectDbMigrateInput, ProjectDbMigrationMetadata } from "@t3tools/contracts/bottega";
import type { Cancellation, Failures, Files } from "./Host.ts";
import type { SqlPolicy } from "./SqlPolicy.ts";

interface MigratorParts {
  readonly crypto: typeof NodeCrypto;
  readonly fs: typeof NodeFS;
  readonly path: typeof NodePath;
  readonly sqlite: typeof NodeSqlite;
  readonly policy: SqlPolicy;
  readonly files: Files;
  readonly failures: Failures;
  readonly cancellation: Cancellation;
  // The contract schema stays on the parent process, so the parent process decodes metadata on request.
  readonly decodeMetadata: (raw: unknown) => Promise<ProjectDbMigrationMetadata>;
}

interface MigrationConnection {
  readonly directory: string;
  readonly writer: NodeSqlite.DatabaseSync;
  readonly reader: NodeSqlite.DatabaseSync;
  readonly assertPresent: () => void;
  readonly run: <A>(operation: () => A) => Promise<A>;
  readonly ensureRevisionTriggersSynced: () => void;
  readonly resetRevisionTriggerSync: () => void;
  readonly beforeMigrationCommit?: (() => void) | undefined;
}

export type MigrationInput = Omit<ProjectDbMigrateInput, "projectId"> & {
  readonly threadId?: ProjectDbMigrationMetadata["threadId"];
};

interface CatalogEntry {
  readonly name: string;
  readonly rootpage: number;
}

interface PreparedMigration {
  readonly name: string;
  readonly sql: string;
  readonly content: string;
  readonly metadata: ProjectDbMigrationMetadata;
  readonly expectedTable?: string;
}

interface StagedMigration extends PreparedMigration {
  readonly id: number;
  readonly existingFile: boolean;
}

export type TableMove = { readonly from: string; readonly to?: string };

export interface CommittedMigration {
  readonly id: number;
  readonly tables: ReadonlyArray<string>;
  readonly createdTables: ReadonlyArray<string>;
  readonly source: ProjectDbMigrationMetadata["source"];
  readonly destructive?: ReadonlyArray<{
    readonly table: string;
    readonly columns?: readonly string[];
  }>;
}

// Host.ts sends this function to the worker as source text. Use only its parameters and globals.
export function makeMigrator({
  crypto,
  fs,
  path,
  sqlite,
  policy: {
    ownedName,
    isInternal,
    isReserved,
    isBaseMetadata,
    baseFieldsCreateSql,
    ensureBaseFieldsLabel,
    defaultBaseColumnKind,
    inTransaction,
    nameKey,
    singleStatement,
    withSqlPolicy,
    quoteIdentifier,
  },
  files: { ensureDirectory, statIfPresent },
  failures: { fail, codeOf },
  cancellation,
  decodeMetadata,
}: MigratorParts) {
  const metadataPrefix = "-- bottega: ";
  const migrationPattern = /^([0-9]{4})_([a-z0-9_]{1,40})\.sql$/;
  const backupPattern = /^data-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z\.db$/;
  const temporaryBackupPattern = /^\.backup-[0-9a-f-]{36}\.tmp(?:-(?:journal|wal|shm))?$/;
  const digest = (content: string | Buffer) =>
    crypto.createHash("sha256").update(content).digest("hex");

  function migrationFailed(cause: unknown): Error {
    const detail =
      cause instanceof Error && codeOf(cause) !== undefined
        ? cause.message
        : cause instanceof Error && "errcode" in cause && typeof cause.errcode === "number"
          ? cause.message.slice(0, 500)
          : "Could not prepare, back up, or apply the migration.";
    return fail("migration_failed", detail);
  }

  function schemaTables(db: NodeSqlite.DatabaseSync): CatalogEntry[] {
    return db
      .prepare("SELECT name, rootpage FROM sqlite_schema WHERE type = 'table'")
      .all()
      .map((row) => ({ name: String(row.name), rootpage: Number(row.rootpage) }))
      .filter((row) => !isInternal(row.name));
  }

  function schemaColumns(db: NodeSqlite.DatabaseSync, tables: readonly CatalogEntry[]) {
    const columns = db.prepare("SELECT name, pk FROM pragma_table_xinfo(?)");
    return tables
      .filter(({ name }) => !isReserved(name))
      .map(({ name }) => {
        const fields = columns.all(name);
        return {
          name,
          columns: fields.map((row) => String(row.name)),
          hasPrimaryKey: fields.some((row) => Number(row.pk) > 0),
        };
      });
  }

  function destructiveChanges(
    db: NodeSqlite.DatabaseSync,
    before: ReturnType<typeof schemaColumns>,
    result: ReturnType<typeof applySql>,
  ): NonNullable<CommittedMigration["destructive"]> {
    const after = new Map(
      schemaColumns(db, result.after).map(({ name, columns }) => [name, columns]),
    );
    const changes: { table: string; columns?: string[] }[] = [];
    for (const table of before) {
      if (result.origins.get(table.name) !== table.name) {
        changes.push({ table: table.name });
        continue;
      }
      const remaining = new Set(after.get(table.name)?.map(nameKey));
      const removed = table.columns.filter((column) => !remaining.has(nameKey(column)));
      if (removed.length) changes.push({ table: table.name, columns: removed });
    }
    return changes;
  }

  function appliedMigrations(db: NodeSqlite.DatabaseSync) {
    return db
      .prepare("SELECT id, name, sha256 FROM _bottega_migrations ORDER BY id")
      .all()
      .map((row) => ({ id: Number(row.id), name: String(row.name), sha256: String(row.sha256) }));
  }

  function reconcileBaseMetadata(
    db: NodeSqlite.DatabaseSync,
    table: string,
    to: string | undefined,
    columns: ReadonlyArray<{ from: string; to?: string }>,
  ) {
    const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?");
    for (const metadata of ["_base_fields", "_base_views"]) {
      if (to === undefined && exists.get(metadata)) {
        db.prepare(
          `DELETE FROM ${quoteIdentifier(metadata)} WHERE table_name = ? COLLATE NOCASE`,
        ).run(table);
      } else if (to !== undefined && to !== table && exists.get(metadata)) {
        db.prepare(
          `UPDATE ${quoteIdentifier(metadata)} SET table_name = ? WHERE table_name = ? COLLATE NOCASE`,
        ).run(to, table);
      }
    }
    if (to === undefined || !columns.length) return;
    if (exists.get("_base_fields")) {
      for (const column of columns) {
        if (column.to === undefined) {
          db.prepare(
            "DELETE FROM _base_fields WHERE table_name = ? COLLATE NOCASE AND column_name = ? COLLATE NOCASE",
          ).run(to, column.from);
        } else {
          db.prepare(
            "UPDATE _base_fields SET column_name = ? WHERE table_name = ? COLLATE NOCASE AND column_name = ? COLLATE NOCASE",
          ).run(column.to, to, column.from);
        }
      }
    }
    if (!exists.get("_base_views")) return;
    const update = db.prepare("UPDATE _base_views SET config = ? WHERE id = ?");
    const configRows = db
      .prepare("SELECT id, config FROM _base_views WHERE table_name = ? COLLATE NOCASE")
      .all(to);
    for (const row of configRows) {
      const original = String(row.config);
      let config: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(original);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
        config = parsed as Record<string, unknown>;
      } catch {
        continue;
      }
      const missing = new Set(Array.isArray(config.missingColumns) ? config.missingColumns : []);
      const columnChange = (name: string) =>
        columns.find(({ from }) => nameKey(from) === nameKey(name));
      function remap(value: unknown) {
        if (typeof value !== "string") return value;
        const change = columnChange(value);
        if (change === undefined) return value;
        if (change.to === undefined) missing.add(value);
        return change.to;
      }
      const widths = config.columnWidths;
      if (widths && typeof widths === "object" && !Array.isArray(widths)) {
        config.columnWidths = Object.fromEntries(
          Object.entries(widths).flatMap(([name, width]) => {
            const change = columnChange(name);
            if (change && change.to === undefined) return [];
            return [[change?.to ?? name, width]];
          }),
        );
      }
      for (const key of [
        "title",
        "cardTitle",
        "groupBy",
        "x",
        "image",
        "coverColumn",
        "location",
      ]) {
        if (typeof config[key] === "string") config[key] = remap(config[key]) ?? "";
      }
      for (const key of ["fields", "hiddenColumns", "cardFields"]) {
        const fields = config[key];
        if (Array.isArray(fields))
          config[key] = fields.map(remap).filter((value) => value !== undefined);
      }
      for (const key of ["filter", "sort", "columnAggregations"]) {
        const rules = config[key];
        if (Array.isArray(rules)) {
          config[key] = rules.flatMap((rule: unknown) => {
            if (typeof rule !== "object" || rule === null || !("column" in rule)) return [rule];
            const column = remap(rule.column);
            return column === undefined ? [] : [{ ...rule, column }];
          });
        }
      }
      const y = config.y;
      if (typeof y === "object" && y !== null && "column" in y)
        config.y = { ...y, column: remap(y.column) ?? "" };
      if (missing.size) config.missingColumns = [...missing];
      const encoded = JSON.stringify(config);
      if (encoded !== original) update.run(encoded, row.id ?? null);
    }
  }

  function applySql(
    db: NodeSqlite.DatabaseSync,
    migration: StagedMigration,
    before: ReadonlyArray<CatalogEntry>,
  ) {
    const mode = migration.expectedTable === undefined ? "migrate" : "createTable";
    const base = migration.metadata.source === "app:bottega.base";
    const schemas = (tables: ReadonlyArray<CatalogEntry>) =>
      new Map(schemaColumns(db, tables).map((table) => [table.name, table]));
    const affected = new Set<string>();
    let current = before;
    let knownTables = schemas(before);
    let origins = new Map(before.map(({ name }) => [name, name]));
    let remaining = migration.sql;
    while (remaining.length > 0) {
      const statement = withSqlPolicy(
        db,
        mode,
        () => {
          let prepared: NodeSqlite.StatementSync;
          try {
            prepared = db.prepare(remaining);
          } catch (cause) {
            if (
              cause instanceof Error &&
              "code" in cause &&
              cause.code === "ERR_INVALID_ARG_VALUE" &&
              cause.message === "The SQL query contains no statements."
            ) {
              return 0;
            }
            throw cause;
          }
          const length = prepared.sourceSQL.length;
          prepared.setReadBigInts(true);
          // Step through statements with result rows so their errors still abort the migration.
          for (const _ of prepared.iterate()) {
            /* Advance through result rows. */
          }
          return length;
        },
        base
          ? {
              readOnlyTables: new Set(
                [...knownTables.values()]
                  .filter(({ hasPrimaryKey }) => !hasPrimaryKey)
                  .map(({ name }) => nameKey(name)),
              ),
            }
          : undefined,
      );
      if (statement.value === 0) break;
      remaining = remaining.slice(statement.value);
      for (const name of statement.tables) affected.add(name);
      if (!statement.changesTableLayout) continue;

      // A table keeps its page across a rename, but a later CREATE can reuse a dropped page.
      const after = schemaTables(db);
      const names = new Set(after.map(({ name }) => name));
      const vanished = new Map(
        current
          .filter(({ name }) => !names.has(name))
          .map(({ name, rootpage }) => [rootpage, name]),
      );
      const nextTables = schemas(after);
      const additions = new Set(
        after.filter(({ name }) => !knownTables.has(name)).map(({ name }) => name),
      );
      for (const { name, rootpage } of after) {
        if (
          additions.has(name) &&
          nameKey(name).startsWith("_base_") &&
          (vanished.has(rootpage) || !isBaseMetadata(db, name))
        ) {
          throw fail("reserved_table", "Base manages that table.");
        }
      }
      const nextOrigins = new Map<string, string>();
      for (const { name, rootpage } of after) {
        const priorName = vanished.get(rootpage);
        const original =
          origins.get(name) ?? (priorName === undefined ? undefined : origins.get(priorName));
        if (original !== undefined) nextOrigins.set(name, original);
      }
      for (const [rootpage, table] of vanished) {
        const renamed = after.find(
          ({ name, rootpage: page }) => page === rootpage && additions.has(name),
        )?.name;
        reconcileBaseMetadata(db, table, renamed, []);
      }
      const altered = statement.alteredTable;
      if (altered !== undefined && names.has(altered)) {
        const previous = knownTables.get(altered)?.columns ?? [];
        const next = nextTables.get(altered)?.columns ?? [];
        const removed = previous.filter((field) => !next.includes(field));
        // Observe each statement. A later ADD can restore the exact previous schema.
        const origin = origins.get(altered);
        if (origin !== undefined && removed.length) {
          const retire = db.prepare(`
            INSERT INTO _bottega_field_identity (table_id, column_name, generation)
            SELECT table_id, ?, 1 FROM _bottega_tables WHERE name = ? AND table_id IS NOT NULL
            ON CONFLICT(table_id, column_name) DO UPDATE SET generation = generation + 1
          `);
          for (const field of removed) retire.run(field, origin);
        }
        const added = next.filter((field) => !previous.includes(field));
        const to = removed.length === 1 && added.length === 1 ? added[0] : undefined;
        reconcileBaseMetadata(
          db,
          altered,
          altered,
          removed.map((from) => (to === undefined ? { from } : { from, to })),
        );
      }
      current = after;
      knownTables = nextTables;
      origins = nextOrigins;
    }
    if (!migration.existingFile && ensureBaseFieldsLabel(db)) {
      affected.add("_base_fields");
    }
    return { after: current, origins, affected };
  }

  function tablePkSignature(db: NodeSqlite.DatabaseSync, tableName: string): string {
    const meta = db
      .prepare("SELECT wr, strict FROM pragma_table_list WHERE schema = 'main' AND name = ?")
      .get(tableName) as { wr?: number; strict?: number } | undefined;
    const pkCols = db
      .prepare("SELECT name, type, pk FROM pragma_table_xinfo(?, 'main') WHERE pk > 0")
      .all(tableName)
      .sort((a, b) => Number(a.pk) - Number(b.pk))
      .map((col) => [String(col.name), String(col.type).toUpperCase()]);
    return JSON.stringify([meta?.wr ?? 0, meta?.strict ?? 0, pkCols]);
  }

  function snapshotTableIdentities(
    db: NodeSqlite.DatabaseSync,
    tables: ReadonlyArray<CatalogEntry>,
  ) {
    const byId = new Map<string, { name: string; rootpage: number; pkSignature: string }>();
    const lookup = db.prepare("SELECT table_id FROM _bottega_tables WHERE name = ?");
    for (const { name, rootpage } of tables) {
      if (isReserved(name) || isInternal(name)) continue;
      const row = lookup.get(name) as { table_id?: string | null } | undefined;
      if (typeof row?.table_id === "string" && row.table_id) {
        byId.set(row.table_id, {
          name,
          rootpage,
          pkSignature: tablePkSignature(db, name),
        });
      }
    }
    return byId;
  }

  function reconcileTables(
    db: NodeSqlite.DatabaseSync,
    migration: StagedMigration,
    before: ReadonlyArray<CatalogEntry>,
    { after, origins, affected }: ReturnType<typeof applySql>,
    beforeIdentities: ReturnType<typeof snapshotTableIdentities>,
  ): string[] {
    const added = after.filter(({ name }) => origins.get(name) !== name);
    const removed = before.filter(({ name }) => origins.get(name) !== name);
    if (added.some(({ name }) => isReserved(name) || ownedName(name))) {
      throw fail("reserved_table", "Bottega manages that table name.");
    }

    if (
      migration.expectedTable !== undefined &&
      (added.length !== 1 || nameKey(added[0]!.name) !== nameKey(migration.expectedTable))
    ) {
      throw fail("invalid_request", "The SQL must create the table named in the request.");
    }

    const descriptions = new Map(
      migration.metadata.tables?.map((table) => [nameKey(table.name), table]),
    );
    const save = db.prepare(`
      INSERT INTO _bottega_tables
        (name, description, group_label, table_id, created_by_thread, created_by_app, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const describe = db.prepare("SELECT * FROM _bottega_tables WHERE name = ?");
    const remove = db.prepare("DELETE FROM _bottega_tables WHERE name = ?");
    const renameCandidates = new Map<string, NonNullable<ReturnType<typeof describe.get>>>();
    const renameCandidatesByKey = new Map<
      string,
      { name: string; row: NonNullable<ReturnType<typeof describe.get>> }
    >();
    const survivingOrigins = new Set(origins.values());
    const rebuiltTableIds = new Set<string>();
    const previousNames = new Set(before.map(({ name }) => nameKey(name)));
    const createdTables: string[] = [];
    for (const table of removed) {
      const metadata = describe.get(table.name);
      if (metadata !== undefined) {
        renameCandidates.set(table.name, metadata);
        renameCandidatesByKey.set(nameKey(table.name), { name: table.name, row: metadata });
      }
      affected.add(table.name);
      remove.run(table.name);
    }
    for (const table of added) {
      affected.add(table.name);
      const key = nameKey(table.name);
      const original = origins.get(table.name);
      const previous = original === undefined ? undefined : renameCandidates.get(original);
      if (previous !== undefined) {
        save.run(
          table.name,
          previous.description ?? null,
          previous.group_label ?? null,
          typeof previous.table_id === "string" && previous.table_id
            ? previous.table_id
            : crypto.randomUUID(),
          previous.created_by_thread ?? null,
          previous.created_by_app ?? null,
          previous.created_at ?? null,
        );
        continue;
      }

      const description = descriptions.get(key);
      if (description === undefined) {
        throw fail("invalid_request", `Give a purpose for the new table "${table.name}".`);
      }
      const droppedSameName = renameCandidatesByKey.get(key);
      const isInPlaceRebuild =
        droppedSameName !== undefined &&
        !survivingOrigins.has(droppedSameName.name) &&
        typeof droppedSameName.row.table_id === "string" &&
        droppedSameName.row.table_id.length > 0;
      const tableId = isInPlaceRebuild ? String(droppedSameName.row.table_id) : crypto.randomUUID();
      if (isInPlaceRebuild) rebuiltTableIds.add(tableId);
      const { source, threadId } = migration.metadata;
      save.run(
        table.name,
        description.description,
        description.groupLabel ?? null,
        tableId,
        threadId ?? null,
        source.startsWith("app:") ? source.slice(4) : null,
        new Date().toISOString(),
      );
      if (original === undefined && !previousNames.has(key) && !key.startsWith("_base_")) {
        createdTables.push(table.name);
      }
    }

    const afterByKey = new Map(after.map((table) => [nameKey(table.name), table]));
    for (const entry of migration.metadata.tables ?? []) {
      if (!entry.fields || entry.fields.length === 0) continue;
      const key = nameKey(entry.name);
      if (key.startsWith("_base_") || isReserved(entry.name) || ownedName(entry.name)) {
        throw fail("invalid_request", "Field metadata cannot be set on Base metadata tables.");
      }
      const targetTable = afterByKey.get(key);
      if (!targetTable) {
        throw fail("invalid_request", `Unknown table "${entry.name}" for field metadata.`);
      }
      const tableCols = db
        .prepare("SELECT name, type FROM pragma_table_xinfo(?)")
        .all(targetTable.name)
        .map((row) => ({ name: String(row.name), type: String(row.type ?? "") }));
      const colByKey = new Map(tableCols.map((col) => [nameKey(col.name), col]));
      const seenCols = new Set<string>();
      const validated: Array<{
        readonly columnName: string;
        readonly insertKind: string;
        readonly updateKind: string | null;
        readonly options: string | null;
        readonly insertHidden: number;
        readonly updateHidden: number | null;
        readonly label: string | null;
      }> = [];
      for (const field of entry.fields) {
        const colKey = nameKey(field.column);
        const actual = colByKey.get(colKey);
        if (!actual) {
          throw fail(
            "invalid_request",
            `Unknown column "${field.column}" on table "${targetTable.name}".`,
          );
        }
        if (seenCols.has(colKey)) {
          throw fail(
            "invalid_request",
            `Duplicate field metadata for column "${actual.name}" on table "${targetTable.name}".`,
          );
        }
        seenCols.add(colKey);
        if (field.label !== undefined && field.label.includes("\0")) {
          throw fail("invalid_request", `Invalid display label for column "${actual.name}".`);
        }
        const insertKind =
          field.kind ??
          (field.options && field.options.length > 0
            ? "select"
            : defaultBaseColumnKind(actual.name, actual.type));
        validated.push({
          columnName: actual.name,
          insertKind,
          updateKind: field.kind ?? null,
          options: field.options !== undefined ? JSON.stringify(field.options) : null,
          insertHidden: field.hidden ? 1 : 0,
          updateHidden: field.hidden !== undefined ? (field.hidden ? 1 : 0) : null,
          label: field.label ?? null,
        });
      }
      const hasBaseFields =
        db
          .prepare(
            "SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = '_base_fields'",
          )
          .get() !== undefined;
      if (!hasBaseFields) {
        db.exec(baseFieldsCreateSql);
        db.prepare(`
          INSERT OR IGNORE INTO _bottega_tables
            (name, description, group_label, table_id, created_by_thread, created_by_app, created_at)
          VALUES (?, ?, NULL, ?, NULL, NULL, ?)
        `).run(
          "_base_fields",
          "How Base displays each column, including display labels, field types, and choices.",
          crypto.randomUUID(),
          new Date().toISOString(),
        );
      } else {
        ensureBaseFieldsLabel(db);
      }
      const upsertField = db.prepare(`
        INSERT INTO _base_fields (table_name, column_name, kind, options, hidden, label)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (table_name, column_name) DO UPDATE SET
          kind = coalesce(?, _base_fields.kind),
          options = coalesce(excluded.options, _base_fields.options),
          hidden = coalesce(?, _base_fields.hidden),
          label = coalesce(excluded.label, _base_fields.label)
      `);
      for (const item of validated) {
        upsertField.run(
          targetTable.name,
          item.columnName,
          item.insertKind,
          item.options,
          item.insertHidden,
          item.label,
          item.updateKind,
          item.updateHidden,
        );
      }
      affected.add("_base_fields");
    }

    const ensureIdentity = db.prepare(
      "INSERT OR IGNORE INTO _bottega_table_identity (table_id, table_epoch) VALUES (?, 0)",
    );
    const bumpEpoch = db.prepare(`
      INSERT INTO _bottega_table_identity (table_id, table_epoch)
      VALUES (?, 1)
      ON CONFLICT (table_id) DO UPDATE SET table_epoch = table_epoch + 1
    `);
    const lookupId = db.prepare("SELECT table_id FROM _bottega_tables WHERE name = ?");
    for (const table of after) {
      if (isReserved(table.name) || isInternal(table.name)) continue;
      const row = lookupId.get(table.name) as { table_id?: string | null } | undefined;
      if (typeof row?.table_id !== "string" || !row.table_id) continue;
      const tableId = row.table_id;
      ensureIdentity.run(tableId);
      const prior = beforeIdentities.get(tableId);
      if (
        rebuiltTableIds.has(tableId) ||
        (prior !== undefined &&
          (prior.rootpage !== table.rootpage ||
            prior.pkSignature !== tablePkSignature(db, table.name)))
      ) {
        bumpEpoch.run(tableId);
      }
    }

    return createdTables;
  }

  async function backUp(connection: MigrationConnection): Promise<string> {
    connection.assertPresent();
    const directory = path.join(connection.directory, "backups");
    ensureDirectory(directory);
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isFile() && temporaryBackupPattern.test(entry.name)) {
        fs.unlinkSync(path.join(directory, entry.name));
      }
    }

    const temporary = path.join(directory, `.backup-${crypto.randomUUID()}.tmp`);
    fs.closeSync(fs.openSync(temporary, "wx", 0o600));
    try {
      await sqlite.backup(connection.reader, temporary);
      connection.assertPresent();
      let timestamp = Date.now();
      let filename: string;
      do {
        const stamp = new Date(timestamp++).toISOString().replaceAll(":", "-");
        filename = path.join(directory, `data-${stamp}.db`);
      } while (statIfPresent(filename) !== undefined);
      fs.renameSync(temporary, filename);
      return filename;
    } finally {
      connection.assertPresent();
      fs.rmSync(temporary, { force: true });
    }
  }

  function pruneBackups(connection: MigrationConnection): void {
    connection.assertPresent();
    const directory = path.join(connection.directory, "backups");
    if (!statIfPresent(directory)?.isDirectory()) return;
    const expired = fs
      .readdirSync(directory)
      .filter((file) => backupPattern.test(file))
      .sort()
      .slice(0, -10);
    for (const file of expired) fs.unlinkSync(path.join(directory, file));
  }

  function removeStagedFile(marker: string, filename: string, committed: boolean) {
    const staged = statIfPresent(marker);
    const published = statIfPresent(filename);
    if (
      !committed &&
      staged?.isFile() &&
      published?.ino === staged.ino &&
      published.dev === staged.dev
    ) {
      fs.unlinkSync(filename);
    }
    fs.rmSync(marker, { force: true });
  }

  async function apply(
    connection: MigrationConnection,
    migration: StagedMigration,
  ): Promise<CommittedMigration> {
    const { directory, writer, assertPresent } = connection;
    const migrationDir = path.join(directory, "migrations");
    const filename = path.join(
      migrationDir,
      `${String(migration.id).padStart(4, "0")}_${migration.name}.sql`,
    );
    const name = path.basename(filename);
    const number = name.slice(0, 5);
    const verifyFile = (shouldExist: boolean) => {
      const matches = fs
        .readdirSync(migrationDir)
        .filter((entry) => entry.startsWith(number) && migrationPattern.test(entry));
      if (
        shouldExist
          ? matches.length === 1 &&
            matches[0] === name &&
            statIfPresent(filename)?.isFile() &&
            fs.readFileSync(filename, "utf8") === migration.content
          : matches.length === 0
      ) {
        return;
      }
      throw fail(
        "migration_modified",
        `Migration ${migration.id} changed while being applied. Check the files and retry.`,
      );
    };
    const marker = path.join(migrationDir, `.pending-${name}`);
    let staged = false;
    let committed = false;
    let backupFile: string | undefined;
    let commitAttempted = false;
    try {
      // The backup reads through a separate connection while this writer holds the SQLite lock.
      backupFile = await backUp(connection);
      assertPresent();
      ensureDirectory(migrationDir);
      verifyFile(migration.existingFile);
      if (!migration.existingFile) {
        fs.writeFileSync(marker, migration.content, { flag: "wx", mode: 0o600 });
        staged = true;
        fs.linkSync(marker, filename);
      }

      const before = schemaTables(writer);
      const beforeColumns = schemaColumns(writer, before);
      const beforeIdentities = snapshotTableIdentities(writer, before);
      const result = applySql(writer, migration, before);
      const destructive = destructiveChanges(writer, beforeColumns, result);
      const currentNames = new Map([...result.origins].map(([to, from]) => [from, to]));
      const tableMoves = before.flatMap(({ name }): TableMove[] => {
        const to = currentNames.get(name);
        if (to === name) return [];
        return [to === undefined ? { from: name } : { from: name, to }];
      });
      writer
        .prepare(
          "INSERT INTO _bottega_migrations (id, name, sha256, source, applied_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          migration.id,
          migration.name,
          digest(migration.content),
          migration.metadata.source,
          new Date().toISOString(),
        );
      if (tableMoves.length) {
        writer
          .prepare("INSERT INTO _bottega_table_moves (migration_id, moves) VALUES (?, ?)")
          .run(migration.id, JSON.stringify(tableMoves));
      }
      const createdTables = reconcileTables(writer, migration, before, result, beforeIdentities);
      connection.beforeMigrationCommit?.();
      await connection.run(() => {
        verifyFile(true);
        commitAttempted = true;
        return cancellation.commit(writer, !migration.existingFile);
      });
      committed = true;
      return {
        id: migration.id,
        tables: [...result.affected].sort(),
        createdTables,
        source: migration.metadata.source,
        ...(destructive.length ? { destructive } : {}),
      };
    } catch (cause) {
      const code = codeOf(cause);
      if (code === "invalid_request" || code === "migration_modified" || code === "quota_exceeded")
        throw cause;
      throw migrationFailed(cause);
    } finally {
      if (staged) {
        try {
          assertPresent();
          removeStagedFile(marker, filename, committed);
        } catch {
          // The next lock holder reconciles the marker against the migration ledger.
        }
      }
      try {
        if (committed) {
          // Only a committed migration prunes: ten failed attempts must not erase the last
          // useful backup.
          pruneBackups(connection);
        } else if (!commitAttempted && backupFile !== undefined) {
          // The commit was never attempted, so the caller rolled the transaction back and the
          // database is unchanged: this attempt's backup duplicates the one before it. When the
          // commit was attempted its outcome is not certain — the backup stays, and nothing is
          // pruned.
          fs.rmSync(backupFile, { force: true });
        }
      } catch {
        // Backup cleanup must preserve the result of the migration transaction.
      }
    }
  }

  async function nextMigration(
    connection: MigrationConnection,
  ): Promise<{ id: number; pending?: StagedMigration }> {
    const directory = path.join(connection.directory, "migrations");
    const recorded = appliedMigrations(connection.writer);
    const stat = statIfPresent(directory);
    if (stat !== undefined && !stat.isDirectory()) {
      throw fail("migration_failed", "The migration folder is unavailable.");
    }
    if (stat !== undefined) {
      // A killed child may have linked a numbered file before its SQLite transaction committed.
      const applied = new Set(
        recorded.map(({ id, name }) => `${String(id).padStart(4, "0")}_${name}.sql`),
      );
      for (const entry of fs.readdirSync(directory)) {
        const name = entry.slice(".pending-".length);
        if (entry.startsWith(".pending-") && migrationPattern.test(name)) {
          removeStagedFile(
            path.join(directory, entry),
            path.join(directory, name),
            applied.has(name),
          );
        }
      }
    }
    const entries = stat === undefined ? [] : fs.readdirSync(directory).sort();

    const migrationFiles = new Map<number, { name: string; content: Buffer }>();
    for (const entry of entries) {
      const match = migrationPattern.exec(entry);
      if (match === null) continue;
      const id = Number(match[1]);
      const file = path.join(directory, entry);
      if (migrationFiles.has(id) || !statIfPresent(file)?.isFile()) {
        throw fail("migration_modified", `Check migration ${entry}.`);
      }
      migrationFiles.set(id, { name: match[2]!, content: fs.readFileSync(file) });
    }

    for (const { id, name, sha256 } of recorded) {
      const file = migrationFiles.get(id);
      if (file === undefined || file.name !== name || digest(file.content) !== sha256) {
        throw fail(
          "migration_modified",
          `Applied migration ${id} (${name}) is missing or has changed.`,
        );
      }
      migrationFiles.delete(id);
    }

    const id = (recorded.at(-1)?.id ?? 0) + 1;
    const next = migrationFiles.entries().next();
    if (next.done) return { id };
    const [number, { name, content: bytes }] = next.value;
    if (number !== id) throw fail("migration_failed", `Migration ${number} is out of order.`);
    const content = bytes.toString("utf8");
    if (content.includes("\0") || !Buffer.from(content).equals(bytes)) {
      throw fail("migration_failed", `Migration ${id} must be UTF-8 SQL.`);
    }
    const headerEnd = content.indexOf("\n");
    const header = content.startsWith(metadataPrefix);
    let metadata: ProjectDbMigrationMetadata = { source: "user" };
    if (header) {
      try {
        metadata = await decodeMetadata(
          JSON.parse(content.slice(metadataPrefix.length, headerEnd)),
        );
      } catch {
        throw fail("migration_failed", `Migration ${id} has an invalid metadata header.`);
      }
    }
    return {
      id,
      pending: {
        id,
        name,
        sql: header ? content.slice(headerEnd + 1) : content,
        content,
        metadata,
        existingFile: true,
      },
    };
  }

  async function applyPendingThen<A>(
    connection: MigrationConnection,
    next: (id: number) => A | Promise<A>,
    onRecovered?: (migration: CommittedMigration) => void,
  ): Promise<A> {
    const { writer } = connection;
    let recovered = false;
    let inNext = false;
    for (;;) {
      try {
        await connection.run(() => writer.exec("BEGIN IMMEDIATE"));
        try {
          connection.ensureRevisionTriggersSynced();
          const { id, pending } = await nextMigration(connection);
          if (pending === undefined) {
            inNext = true;
            return await next(id);
          }
          const committed = await apply(connection, pending);
          recovered = true;
          onRecovered?.(committed);
        } finally {
          if (writer.isTransaction) {
            writer.exec("ROLLBACK");
            connection.resetRevisionTriggerSync();
          }
        }
      } catch (cause) {
        if (recovered && inNext) {
          // All pending legacy files succeeded before `next` rejected; upgrade `_base_fields` now.
          try {
            await connection.run(() =>
              inTransaction(writer, false, () => {
                ensureBaseFieldsLabel(writer);
              }),
            );
          } catch {
            // Preserve the original failure from `next`.
          }
        }
        if (codeOf(cause) !== undefined) throw cause;
        throw migrationFailed(cause);
      }
    }
  }

  async function migrate(
    connection: MigrationConnection,
    input: MigrationInput,
    expectedTable?: string,
    onRecovered?: (migration: CommittedMigration) => void,
  ): Promise<CommittedMigration> {
    const { name, sql, ...rawMetadata } = input;
    if (!/^[a-z0-9_]{1,40}$/.test(name) || !sql.trim() || sql.includes("\0")) {
      throw fail("invalid_request", "Give a migration name and SQL.");
    }
    let metadata: ProjectDbMigrationMetadata;
    try {
      metadata = await decodeMetadata(rawMetadata);
    } catch {
      throw fail("invalid_request", "Check the migration source and table purposes.");
    }
    return applyPendingThen(
      connection,
      (id) => {
        if (id > 9999) throw fail("migration_failed", "The migration numbers are exhausted.");
        if (expectedTable !== undefined) {
          const existing = connection.writer
            .prepare(`
            SELECT s.name, c.description FROM sqlite_schema s
            LEFT JOIN _bottega_tables c ON c.name = s.name
            WHERE s.type IN ('table', 'view') AND s.name = ? COLLATE NOCASE
          `)
            .get(expectedTable);
          if (existing !== undefined) {
            const description = existing.description ? ` ${String(existing.description)}` : "";
            throw fail(
              "invalid_request",
              `"${String(existing.name)}" already exists.${description}`,
            );
          }
        }
        const statement = expectedTable === undefined ? sql : singleStatement(sql);
        return apply(connection, {
          id,
          name,
          sql: statement,
          content: metadataPrefix + JSON.stringify(metadata) + "\n" + statement,
          metadata,
          existingFile: false,
          ...(expectedTable === undefined ? {} : { expectedTable }),
        });
      },
      onRecovered,
    );
  }

  async function migrateCheck(connection: MigrationConnection, input: MigrationInput) {
    const { name, sql, ...rawMetadata } = input;
    if (!/^[a-z0-9_]{1,40}$/.test(name) || !sql.trim() || sql.includes("\0")) {
      throw fail("invalid_request", "Give a migration name and SQL.");
    }
    const metadata = await decodeMetadata(rawMetadata);
    const { writer } = connection;
    const id = (appliedMigrations(writer).at(-1)?.id ?? 0) + 1;
    writer.exec("BEGIN IMMEDIATE");
    try {
      connection.ensureRevisionTriggersSynced();
      const before = schemaTables(writer);
      const beforeIdentities = snapshotTableIdentities(writer, before);
      const result = applySql(
        writer,
        { id, name, sql, content: sql, metadata, existingFile: false },
        before,
      );
      reconcileTables(
        writer,
        { id, name, sql, content: sql, metadata, existingFile: false },
        before,
        result,
        beforeIdentities,
      );
      writer
        .prepare(
          "INSERT INTO _bottega_migrations (id, name, sha256, source, applied_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(id, name, digest(sql), metadata.source, new Date().toISOString());
      await cancellation.commit(writer, true);
      return { id, tables: [...result.affected], source: metadata.source };
    } catch (cause) {
      if (writer.isTransaction) {
        writer.exec("ROLLBACK");
        connection.resetRevisionTriggerSync();
      }
      throw migrationFailed(cause);
    }
  }

  async function recover(connection: MigrationConnection): Promise<ReadonlyArray<string>> {
    const touched = new Set<string>();
    await applyPendingThen(
      connection,
      async () => {
        if (ensureBaseFieldsLabel(connection.writer)) {
          await cancellation.commit(connection.writer, false);
          touched.add("_base_fields");
        }
      },
      (committed) => {
        for (const table of committed.tables) touched.add(table);
      },
    );
    return [...touched];
  }

  return { migrate, migrateCheck, recover };
}
