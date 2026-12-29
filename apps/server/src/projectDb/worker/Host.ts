/**
 * [INPUT]: The Connection, Migrator, and SqlPolicy factories, and the Node built-ins the subprocess loads.
 * [OUTPUT]: workerSource and runConnectionWorker for the project database subprocess, plus its IPC messages.
 * [POS]: The entry of the database subprocess. It serves one project's connection to ConnectionWorker.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The subprocess has no Effect runtime and loads the Node built-ins itself.
import {
  inspectProjectTables,
  type ProjectAppSchema,
  type ProjectAppStorage,
} from "./ProjectAppTables.ts";
import { accessBase, type SourceInput, type SourceResult } from "./BaseSource.ts";
import { projectRecords, recordPolicy, type ProjectRecordScope } from "./ProjectRecords.ts";
import type { ProjectRecordsResult } from "@t3tools/contracts/bottega";
import type * as NodeCrypto from "node:crypto";
import type * as NodeFS from "node:fs";
import type * as NodeOS from "node:os";
import type * as NodePath from "node:path";
import type * as NodeSqlite from "node:sqlite";
import type * as NodeTimersPromises from "node:timers/promises";
import type * as NodeURL from "node:url";
import * as NodeModule from "node:module";
import type {
  ProjectDbApplyRetentionOptions,
  ProjectDbErrorCode,
  ProjectDbMetadataResult,
  ProjectDbMigrationMetadata,
  ProjectDbPreviewRetentionResult,
  ProjectDbQueryResult,
  ProjectDbRetentionPolicy,
  ProjectDbTableVisibilityOptions,
  ProjectDbTableVisibilityResult,
  ProjectDbTablesResult,
} from "@t3tools/contracts/bottega";
import {
  makeConnection,
  type BaseCatalog,
  type Connection,
  type ExecInput,
  type ExecResult,
  type QueryInput,
  type RestoreTableInput,
  type RestoreTableResult,
  type TransactionInput,
  type TransactionResult,
  type TrashTableInput,
  type TrashTableResult,
  type UpdateAttachmentsInput,
  type UpdateAttachmentsResult,
  type UpdateRowInput,
  type UpdateRowResult,
  type VacuumSnapshotInput,
  type VacuumSnapshotResult,
  type VerifyAttachmentTargetInput,
  type VerifyAttachmentTargetResult,
} from "./Connection.ts";
import { makeMigrator, type CommittedMigration, type MigrationInput } from "./Migrator.ts";
import {
  makeRetentionEngine,
  type ApplyRetentionWorkerResult,
  type EnforceRetentionWorkerResult,
} from "./RetentionEngine.ts";
import { makeSqlPolicy, nameKey } from "./SqlPolicy.ts";

export interface Failures {
  readonly fail: (code: ProjectDbErrorCode, message: string) => Error;
  readonly codeOf: (cause: unknown) => ProjectDbErrorCode | undefined;
}

export interface Cancellation {
  readonly commit: (database: NodeSqlite.DatabaseSync, final: boolean) => Promise<void>;
}

export interface Files {
  readonly statIfPresent: (path: string) => NodeFS.Stats | undefined;
  readonly statDirectoryIfPresent: (path: string) => NodeFS.Stats | undefined;
  readonly ensureDirectory: (path: string) => void;
  readonly removeIfPresent: (path: string) => void;
  readonly copyDatabaseForReadOnly?: (directory: string) => {
    readonly filename: string;
    readonly cleanup: () => void;
  };
}

export interface Operations {
  readonly baseGeneration: { readonly input: null; readonly output: string | null };
  readonly accessBase: { readonly input: SourceInput; readonly output: SourceResult };
  readonly appRecords: {
    readonly input: ProjectRecordScope;
    readonly output: ReturnType<typeof projectRecords>;
  };
  readonly appRecordsReadOnly: {
    readonly input: { directory: string; scope: ProjectRecordScope };
    readonly output: ProjectRecordsResult;
  };
  readonly appStorage: { readonly input: ProjectAppSchema; readonly output: ProjectAppStorage };
  readonly appStorageReadOnly: {
    readonly input: { directory: string; schema: ProjectAppSchema };
    readonly output: ProjectAppStorage;
  };
  readonly open: {
    readonly input:
      | string
      | {
          readonly directory: string;
          readonly empty?: boolean | undefined;
          readonly baseGeneration?: string | undefined;
          readonly timeZone?: string | undefined;
          readonly maxBytes?: number | undefined;
        };
    readonly output: ReadonlyArray<string>;
  };
  readonly check: { readonly input: null; readonly output: null };
  readonly query: { readonly input: QueryInput; readonly output: ProjectDbQueryResult };
  readonly queryReadOnly: {
    readonly input: {
      readonly directory: string;
      readonly request: QueryInput;
    };
    readonly output: ProjectDbQueryResult;
  };
  readonly exec: { readonly input: ExecInput; readonly output: ExecResult };
  readonly transaction: { readonly input: TransactionInput; readonly output: TransactionResult };
  readonly setTableVisibility: {
    readonly input: ProjectDbTableVisibilityOptions;
    readonly output: ProjectDbTableVisibilityResult;
  };
  readonly getMetadata: { readonly input: null; readonly output: ProjectDbMetadataResult };
  readonly previewRetentionPolicy: {
    readonly input: {
      readonly policy: ProjectDbRetentionPolicy;
      readonly nowMs?: number | undefined;
    };
    readonly output: ProjectDbPreviewRetentionResult;
  };
  readonly applyRetentionPolicy: {
    readonly input: {
      readonly options: ProjectDbApplyRetentionOptions;
      readonly nowMs?: number | undefined;
    };
    readonly output: ApplyRetentionWorkerResult;
  };
  readonly enforceDueRetention: {
    readonly input: { readonly nowMs?: number | undefined };
    readonly output: EnforceRetentionWorkerResult;
  };
  readonly updateRow: { readonly input: UpdateRowInput; readonly output: UpdateRowResult };
  readonly updateAttachments: {
    readonly input: UpdateAttachmentsInput;
    readonly output: UpdateAttachmentsResult;
  };
  readonly verifyAttachmentTarget: {
    readonly input: VerifyAttachmentTargetInput;
    readonly output: VerifyAttachmentTargetResult;
  };
  readonly verifyAttachmentTargetReadOnly: {
    readonly input: {
      readonly directory: string;
      readonly request: VerifyAttachmentTargetInput;
    };
    readonly output: VerifyAttachmentTargetResult;
  };
  readonly catalog: {
    readonly input: number;
    readonly output: BaseCatalog;
  };
  readonly tables: { readonly input: null; readonly output: ProjectDbTablesResult };
  readonly metadataReadOnly: {
    readonly input: { readonly directory: string };
    readonly output: ProjectDbMetadataResult;
  };
  readonly transactionReadOnly: {
    readonly input: { readonly directory: string; readonly request: TransactionInput };
    readonly output: TransactionResult;
  };
  readonly tablesReadOnly: {
    readonly input: { readonly directory: string };
    readonly output: ProjectDbTablesResult;
  };
  readonly trashTable: { readonly input: TrashTableInput; readonly output: TrashTableResult };
  readonly restoreTable: { readonly input: RestoreTableInput; readonly output: RestoreTableResult };
  readonly migrate: {
    readonly input: { readonly migration: MigrationInput; readonly expectedTable?: string };
    readonly output: CommittedMigration;
  };
  readonly vacuumSnapshot: {
    readonly input: VacuumSnapshotInput;
    readonly output: VacuumSnapshotResult;
  };
  readonly vacuumSnapshotReadOnly: {
    readonly input: {
      readonly directory: string;
      readonly tempPath: string;
    };
    readonly output: VacuumSnapshotResult;
  };
}

type Request = {
  readonly [Op in keyof Operations]: {
    readonly caller?: "app" | "host" | "agent";
    readonly op: Op;
    readonly input: Operations[Op]["input"];
  };
}[keyof Operations];

export type ToWorker =
  | Request
  | { readonly decoded: ProjectDbMigrationMetadata | null }
  | { readonly commit: true }
  | { readonly shutdown: true };

export type FromWorker =
  | { readonly type: "done"; readonly value: unknown }
  | { readonly type: "failed"; readonly code: ProjectDbErrorCode; readonly message: string }
  | { readonly type: "recovered"; readonly migration: CommittedMigration }
  | { readonly type: "decode"; readonly raw: unknown }
  | { readonly type: "commit"; readonly final: boolean }
  | { readonly type: "commitFinished" };

interface Parts {
  readonly accessBase: typeof accessBase;
  readonly recordPolicy: typeof recordPolicy;
  readonly projectRecords: typeof projectRecords;
  readonly inspectProjectTables: typeof inspectProjectTables;
  readonly nameKey: typeof nameKey;
  readonly makeSqlPolicy: typeof makeSqlPolicy;
  readonly makeRetentionEngine: typeof makeRetentionEngine;
  readonly makeConnection: typeof makeConnection;
  readonly makeMigrator: typeof makeMigrator;
}

// workerSource holds this function as source text. Use only its parameters and globals.
function serve(require: NodeJS.Require, parts: Parts): void {
  const crypto = require("node:crypto") as typeof NodeCrypto;
  const fs = require("node:fs") as typeof NodeFS;
  const os = require("node:os") as typeof NodeOS;
  const path = require("node:path") as typeof NodePath;
  const sqlite = require("node:sqlite") as typeof NodeSqlite;
  const timers = require("node:timers/promises") as typeof NodeTimersPromises;
  const url = require("node:url") as typeof NodeURL;
  if (!process.send) return;
  process.on("disconnect", () => process.exit(0));
  const post = (message: FromWorker) => process.send?.(message);

  const codes = new WeakMap<Error, ProjectDbErrorCode>();
  const failures: Failures = {
    fail(code, message) {
      const error = new Error(message);
      codes.set(error, code);
      return error;
    },
    codeOf: (cause) => (cause instanceof Error ? codes.get(cause) : undefined),
  };
  let approveCommit: (() => void) | undefined;
  const cancellation: Cancellation = {
    async commit(database, final) {
      await new Promise<void>((resolve) => {
        approveCommit = resolve;
        post({ type: "commit", final });
      });
      try {
        database.exec("COMMIT");
      } finally {
        post({ type: "commitFinished" });
      }
    },
  };
  const files: Files = {
    statIfPresent: (target) => fs.lstatSync(target, { throwIfNoEntry: false }),
    statDirectoryIfPresent: (target) => fs.statSync(target, { throwIfNoEntry: false }),
    ensureDirectory(target) {
      try {
        fs.mkdirSync(target, { mode: 0o700 });
      } catch (cause) {
        if (!files.statIfPresent(target)?.isDirectory()) throw cause;
      }
    },
    removeIfPresent(target) {
      fs.rmSync(target, { force: true });
    },
    copyDatabaseForReadOnly(directory) {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "bottega-projectdb-ro-"));
      try {
        const sourceFilename = path.join(directory, "data.db");
        const copiedFilename = path.join(tempDir, "data.db");
        // The workspace lock excludes host writes. Detect other writers or a
        // checkpoint changing the file set while the private snapshot is copied.
        const signature = () =>
          ["", "-wal", "-journal"]
            .map((suffix) => {
              const stat = fs.lstatSync(sourceFilename + suffix, {
                throwIfNoEntry: false,
                bigint: true,
              });
              if (!stat) return null;
              if (!stat.isFile()) throw new Error("Invalid project database file.");
              return [stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join("/");
            })
            .join("|");
        const before = signature();
        fs.copyFileSync(sourceFilename, copiedFilename);
        for (const suffix of ["-wal", "-journal"]) {
          const sidecar = sourceFilename + suffix;
          if (fs.lstatSync(sidecar, { throwIfNoEntry: false })?.isFile()) {
            fs.copyFileSync(sidecar, copiedFilename + suffix);
          }
        }
        if (signature() !== before)
          throw failures.fail(
            "db_error",
            "The project database changed during the read. Try again.",
          );
        return {
          filename: copiedFilename,
          cleanup() {
            fs.rmSync(tempDir, { recursive: true, force: true });
          },
        };
      } catch (cause) {
        fs.rmSync(tempDir, { recursive: true, force: true });
        throw cause;
      }
    },
  };

  let decoded: ((metadata: ProjectDbMigrationMetadata | null) => void) | undefined;
  const decodeMetadata = (raw: unknown) =>
    new Promise<ProjectDbMigrationMetadata>((resolve, reject) => {
      decoded = (metadata) =>
        metadata === null ? reject(new Error("The metadata is invalid.")) : resolve(metadata);
      post({ type: "decode", raw });
    });

  const policy = parts.makeSqlPolicy({
    nameKey: parts.nameKey,
    sqlite,
    sleep: timers.setTimeout,
    failures,
    cancellation,
  });
  const retention = parts.makeRetentionEngine({
    policy,
    failures,
  });
  const {
    open,
    queryReadOnly,
    tablesReadOnly,
    appRecordsReadOnly,
    appStorageReadOnly,
    metadataReadOnly,
    transactionReadOnly,
    vacuumSnapshotReadOnly,
    verifyAttachmentTargetReadOnly,
  } = parts.makeConnection({
    accessBase: parts.accessBase,
    projectRecords: parts.projectRecords,
    recordPolicy: parts.recordPolicy,
    inspectProjectTables: parts.inspectProjectTables,
    path,
    sqlite,
    pathToFileURL: url.pathToFileURL,
    policy,
    retention,
    files,
    failures,
    newConnectionId: crypto.randomUUID,
    sha256: (text) => crypto.createHash("sha256").update(text).digest("hex"),
  });
  const migrator = parts.makeMigrator({
    crypto,
    fs,
    path,
    sqlite,
    policy,
    files,
    failures,
    cancellation,
    decodeMetadata,
  });
  let connection: Connection | undefined;

  const run = async (request: Request): Promise<unknown> => {
    policy.setCaller(request.caller ?? "agent");
    if (request.op === "appRecordsReadOnly")
      return appRecordsReadOnly(request.input.directory, request.input.scope);
    if (request.op === "appStorageReadOnly")
      return appStorageReadOnly(request.input.directory, request.input.schema);
    if (request.op === "queryReadOnly") {
      return queryReadOnly(request.input.directory, request.input.request);
    }
    if (request.op === "metadataReadOnly") return metadataReadOnly(request.input.directory);
    if (request.op === "transactionReadOnly")
      return transactionReadOnly(request.input.directory, request.input.request);
    if (request.op === "tablesReadOnly") {
      return tablesReadOnly(request.input.directory);
    }
    if (request.op === "vacuumSnapshotReadOnly") {
      return vacuumSnapshotReadOnly(request.input.directory, request.input.tempPath);
    }
    if (request.op === "verifyAttachmentTargetReadOnly") {
      return verifyAttachmentTargetReadOnly(request.input.directory, request.input.request);
    }
    if (request.op === "open") {
      const input = request.input;
      const opened =
        typeof input === "string"
          ? await open(input)
          : await open(
              input.directory,
              typeof input.empty === "boolean" ? { empty: input.empty } : undefined,
              {
                timeZone: input.timeZone,
                maxBytes: input.maxBytes,
                baseGeneration: input.baseGeneration,
              },
            );
      let recoveredTables: ReadonlyArray<string> = [];
      try {
        if (!opened.check) recoveredTables = await migrator.recover(opened);
        opened.resetRevisionTriggerSync();
        opened.assertPresent();
      } catch (cause) {
        opened.close();
        throw cause;
      }
      connection = opened;
      return recoveredTables;
    }
    const active = connection;
    if (active === undefined) throw failures.fail("db_error", "The database is not open.");
    active.assertPresent();
    policy.readOwners(active.writer);
    switch (request.op) {
      case "baseGeneration":
        return active.baseGeneration();
      case "accessBase":
        return active.accessBase(request.input);
      case "appRecords":
        return active.appRecords(request.input);
      case "appStorage":
        return active.appStorage(request.input);
      case "check":
        return null;
      case "query":
        return active.query(request.input);
      case "exec":
        return active.exec(request.input);
      case "transaction":
        return active.transaction(request.input);
      case "setTableVisibility":
        return active.setTableVisibility(request.input);
      case "getMetadata":
        return active.getMetadata();
      case "previewRetentionPolicy":
        return active.previewRetentionPolicy(request.input);
      case "applyRetentionPolicy":
        return active.applyRetentionPolicy(request.input);
      case "enforceDueRetention":
        return active.enforceDueRetention(request.input.nowMs);
      case "updateRow":
        return active.updateRow(request.input);
      case "updateAttachments":
        return active.updateAttachments(request.input);
      case "verifyAttachmentTarget":
        return active.verifyAttachmentTarget(request.input);
      case "catalog":
        return active.catalog(request.input);
      case "tables":
        return active.tables();
      case "trashTable":
        return active.trashTable(request.input);
      case "restoreTable":
        return active.restoreTable(request.input);
      case "vacuumSnapshot":
        return active.vacuumSnapshot(request.input);
      case "migrate": {
        if (active.check) {
          const committed = await migrator.migrateCheck(active, request.input.migration);
          active.resetRevisionTriggerSync();
          active.recordWrites(committed.tables);
          return committed;
        }
        const committed = await migrator.migrate(
          active,
          request.input.migration,
          request.input.expectedTable,
          (migration) => {
            active.resetRevisionTriggerSync();
            active.recordWrites(migration.tables);
            post({ type: "recovered", migration });
          },
        );
        active.resetRevisionTriggerSync();
        active.recordWrites(committed.tables);
        return committed;
      }
    }
  };

  process.on("message", (message: ToWorker) => {
    if ("shutdown" in message) {
      try {
        connection?.close();
      } finally {
        process.exit(0);
      }
    }
    if ("commit" in message) {
      approveCommit?.();
      approveCommit = undefined;
      return;
    }
    if ("decoded" in message) {
      decoded?.(message.decoded);
      decoded = undefined;
      return;
    }
    void run(message).then(
      (value) => post({ type: "done", value }),
      (cause: unknown) => {
        const code = failures.codeOf(cause);
        if (code !== undefined && cause instanceof Error) {
          post({ type: "failed", code, message: cause.message });
          return;
        }
        post({
          type: "failed",
          code: "db_error",
          message:
            cause instanceof Error && "errcode" in cause && typeof cause.errcode === "number"
              ? cause.message.slice(0, 500)
              : "The project database files could not be accessed.",
        });
      },
    );
  });
}

export function runConnectionWorker(): void {
  serve(NodeModule.createRequire(import.meta.url), {
    nameKey,
    makeSqlPolicy,
    makeRetentionEngine,
    makeConnection,
    accessBase,
    projectRecords,
    recordPolicy,
    inspectProjectTables,
    makeMigrator,
  });
}

export const workerSource = `"use strict";
(${serve.toString()})(require, {
  nameKey: ${nameKey.toString()},
  makeSqlPolicy: ${makeSqlPolicy.toString()},
  makeRetentionEngine: ${makeRetentionEngine.toString()},
  recordPolicy: ${recordPolicy.toString()},
  accessBase: ${accessBase.toString()},
  projectRecords: ${projectRecords.toString()},
  inspectProjectTables: ${inspectProjectTables.toString()},
  makeConnection: ${makeConnection.toString()},
  makeMigrator: ${makeMigrator.toString()},
});`;
