/**
 * [INPUT]: ServerSettings, ManagedSettings, SqlClient, FileSystem, Path, NodeSqliteClient.readOnly, and fromJsonStringPretty.
 * [OUTPUT]: `seedFreshInstallServerDefaults` — seeds and exclusively persists fresh-install-only server defaults without overwriting existing or concurrently created settings files.
 * [POS]: Bottega startup hook called once on initial load from `apps/server/src/serverSettings.ts` when `settings.json` does not exist yet.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ServerSettings } from "@t3tools/contracts/settings";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { fromJsonStringPretty } from "@t3tools/shared/schemaJson";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";

import type * as ManagedSettings from "../policy/managedSettings.ts";

const FreshInstallSeedFile = Schema.Struct({
  storageCleanup: Schema.Struct({
    worktreeOnDelete: Schema.Literal(true),
  }),
});
const encodeFreshInstallSeedJson = Schema.encodeSync(fromJsonStringPretty(FreshInstallSeedFile));

function isWorktreeOnDeleteManaged(managed: ManagedSettings.ManagedSettings): boolean {
  if (
    managed.lockedPaths.includes("storageCleanup") ||
    managed.lockedPaths.includes("storageCleanup.worktreeOnDelete")
  ) {
    return true;
  }
  const defaultsOverlay = managed.withDefaults({});
  return (
    Predicate.isObject(defaultsOverlay) &&
    Predicate.isObject(defaultsOverlay.storageCleanup) &&
    defaultsOverlay.storageCleanup.worktreeOnDelete !== undefined
  );
}

type FreshInstallSeedOutcome =
  | { readonly _tag: "unchanged"; readonly settings: ServerSettings }
  | { readonly _tag: "seeded"; readonly settings: ServerSettings }
  | { readonly _tag: "conflict" };

/**
 * Enables clean worktree removal on thread delete only for fresh installations (no `settings.json`,
 * no symlink at `settingsPath`, and no project or thread history in SQLite, including deleted rows),
 * persisting via exclusive creation (`wx`) so a concurrently created settings file always wins.
 */
export const seedFreshInstallServerDefaults = Effect.fn(
  "freshInstallDefaults.seedFreshInstallServerDefaults",
)(function* (input: {
  readonly settings: ServerSettings;
  readonly managed: ManagedSettings.ManagedSettings;
  readonly sql: SqlClient.SqlClient;
  readonly fs: FileSystem.FileSystem;
  readonly pathService: Path.Path;
  readonly settingsPath: string;
}) {
  const { settings, managed, sql, fs, pathService, settingsPath } = input;
  if (settings.storageCleanup.worktreeOnDelete || isWorktreeOnDeleteManaged(managed)) {
    return { _tag: "unchanged", settings } satisfies FreshInstallSeedOutcome;
  }

  const isSymlink = yield* fs.readLink(settingsPath).pipe(
    Effect.as(true),
    Effect.orElseSucceed(() => false),
  );
  if (isSymlink) {
    return { _tag: "unchanged", settings } satisfies FreshInstallSeedOutcome;
  }

  const rows = yield* sql<{ readonly hasHistory: number }>`
    SELECT (
      EXISTS(SELECT 1 FROM projection_projects) OR
      EXISTS(SELECT 1 FROM projection_threads) OR
      EXISTS(SELECT 1 FROM orchestration_v2_projection_threads)
    ) AS "hasHistory"
  `.pipe(NodeSqliteClient.readOnly);

  if ((rows[0]?.hasHistory ?? 0) !== 0) {
    return { _tag: "unchanged", settings } satisfies FreshInstallSeedOutcome;
  }

  const seeded: ServerSettings = {
    ...settings,
    storageCleanup: {
      ...settings.storageCleanup,
      worktreeOnDelete: true,
    },
  };

  const contents = `${encodeFreshInstallSeedJson({ storageCleanup: { worktreeOnDelete: true } })}\n`;
  const writeOutcome = yield* fs
    .makeDirectory(pathService.dirname(settingsPath), { recursive: true })
    .pipe(
      Effect.andThen(fs.writeFileString(settingsPath, contents, { flag: "wx" })),
      Effect.result,
    );

  if (Result.isFailure(writeOutcome)) {
    if (writeOutcome.failure.reason._tag === "AlreadyExists") {
      return { _tag: "conflict" } satisfies FreshInstallSeedOutcome;
    }
    yield* Effect.logWarning("failed to persist fresh-install server defaults", {
      path: settingsPath,
      error: writeOutcome.failure,
    });
  }

  return { _tag: "seeded", settings: seeded } satisfies FreshInstallSeedOutcome;
});
